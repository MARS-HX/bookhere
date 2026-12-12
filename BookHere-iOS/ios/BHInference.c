#include "BHInference.h"
#include "llama.h"
#include <stdint.h>
#include <string.h>

enum { Budget = 4096, Batch = 128 };

void BHInferenceSetup(void) {
    llama_backend_init();
}

static bool interrupted(void *opaque) {
    const BHQuestion *q = opaque;
    return q->stopped && q->stopped(q->state);
}

static bool keepLoading(float progress, void *opaque) {
    (void)progress;
    return !interrupted(opaque);
}

static int encode(const struct llama_vocab *vocab, const char *text,
                  llama_token *dest, int capacity) {
    size_t bytes = strlen(text);
    if (!bytes || bytes > 65536 || capacity < 1) return -1;
    return llama_tokenize(vocab, text, (int32_t)bytes, dest, capacity, false, true);
}

// Fit complete turns. Never silently cut the reader's question or the excerpt.
static int prompt(const struct llama_vocab *vocab, const BHQuestion *q,
                  llama_token *tokens, int max) {
    int system = encode(vocab, q->instruction, tokens, max);
    if (system <= 0) return -1;
    int used = encode(vocab, q->request, tokens + system, max - system);
    if (used <= 0) return -1;
    llama_token past[Budget];
    for (int i = 2; i >= 0; --i) {
        if (!q->turns[i]) continue;
        int count = encode(vocab, q->turns[i], past, max - system - used);
        if (count <= 0) break;
        memmove(tokens + system + count, tokens + system, used * sizeof(*tokens));
        memcpy(tokens + system, past, count * sizeof(*past));
        used += count;
    }
    return system + used;
}

BHAnswerStatus BHInfer(const BHQuestion *q, char *output, size_t capacity, bool *truncated) {
    if (!q || !q->modelPath || !q->instruction || !q->request || !output ||
        capacity < 2 || capacity > INT32_MAX || !truncated) return BHAnswerFailed;
    *truncated = false;
    output[0] = '\0';
    if (interrupted((void *)q)) return BHAnswerStopped;
    struct llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    mp.use_mmap = true;
    mp.use_mlock = false;
    mp.use_extra_bufts = false;
    mp.progress_callback = keepLoading;
    mp.progress_callback_user_data = (void *)q;
    struct llama_model *model = llama_model_load_from_file(q->modelPath, mp);
    struct llama_context *ctx = NULL;
    struct llama_sampler *sampler = NULL;
    BHAnswerStatus status = BHAnswerLoadFailed;
    if (!model) goto done;
    const struct llama_vocab *vocab = llama_model_get_vocab(model);
    if (!vocab) goto done;
    llama_token tokens[Budget];
    const int limit = q->shortNote ? 128 : 384;
    int count = prompt(vocab, q, tokens, Budget - limit);
    if (count < 1) {
        status = BHAnswerTooLong;
        goto done;
    }
    if (interrupted((void *)q)) goto done;
    status = BHAnswerFailed;
    struct llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t)((count + limit + 255) / 256 * 256);
    cp.n_threads = cp.n_threads_batch = 3;
    cp.n_batch = cp.n_ubatch = Batch;
    cp.offload_kqv = false;
    cp.op_offload = false;
    cp.abort_callback = interrupted;
    cp.abort_callback_data = (void *)q;
    ctx = llama_init_from_model(model, cp);
    if (!ctx) goto done;
    for (int offset = 0; offset < count; offset += Batch) {
        int n = count - offset;
        if (interrupted((void *)q) ||
            llama_decode(ctx, llama_batch_get_one(tokens + offset, n < Batch ? n : Batch))) goto done;
    }
    sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
    if (!sampler) goto done;
    llama_sampler_chain_add(sampler, llama_sampler_init_penalties(64, 1.08f, 0.0f, 0.0f));
    llama_sampler_chain_add(sampler, llama_sampler_init_top_k(20));
    llama_sampler_chain_add(sampler, llama_sampler_init_top_p(0.80f, 1));
    llama_sampler_chain_add(sampler, llama_sampler_init_temp(0.55f));
    llama_sampler_chain_add(sampler, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    size_t bytes = 0;
    for (int i = 0; i < limit; ++i) {
        if (interrupted((void *)q)) goto done;
        llama_token token = llama_sampler_sample(sampler, ctx, -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        int n = llama_token_to_piece(vocab, token, output + bytes,
                                     (int32_t)(capacity - bytes - 1), 0, false);
        if (n < 0) {
            *truncated = true;
            break;
        }
        bytes += n;
        output[bytes] = '\0';
        if (i == limit - 1) {
            *truncated = true;
            break;
        }
        if (llama_decode(ctx, llama_batch_get_one(&token, 1))) goto done;
    }
    output[bytes] = '\0';
    if (bytes) status = BHAnswerOK;
done:
    if (sampler) llama_sampler_free(sampler);
    if (ctx) llama_free(ctx);
    if (model) llama_model_free(model);
    return interrupted((void *)q) ? BHAnswerStopped : status;
}

