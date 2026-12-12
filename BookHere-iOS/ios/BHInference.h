#pragma once
#include <stdbool.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    BHAnswerOK, BHAnswerStopped, BHAnswerLoadFailed, BHAnswerTooLong, BHAnswerFailed
} BHAnswerStatus;

typedef struct {
    const char *modelPath;
    const char *instruction;
    const char *turns[3]; // oldest first, followed by NULL entries
    const char *request;
    bool shortNote;
    bool (*stopped)(void *state);
    void *state;
} BHQuestion;

// Call setup once. Serialize calls on a worker queue. Each call releases its
// context and model before returning, even when interrupted by a memory warning.
void BHInferenceSetup(void);
BHAnswerStatus BHInfer(const BHQuestion *question, char *answer, size_t capacity, bool *truncated);

#ifdef __cplusplus
}
#endif

