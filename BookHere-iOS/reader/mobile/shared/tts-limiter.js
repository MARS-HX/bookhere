const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function retryDelay(value, backoff, now) {
  if (!value) return backoff;
  const seconds = Number(value);
  const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(milliseconds) ? Math.max(backoff, milliseconds) : backoff;
}

function limited() {
  return Object.assign(Error('语音服务请求过于频繁，已暂停请求。请稍后继续朗读。'), { status: 429 });
}

export function createTtsLimiter({ interval = 3000, sleep = delay, now = Date.now } = {}) {
  const lanes = new Map();
  return function schedule(provider, request, consume = response => response) {
    if (!lanes.has(provider)) lanes.set(provider, { tail:Promise.resolve(), count:0, readyAt:0 });
    const lane = lanes.get(provider);
    if (lane.count >= 8) throw limited();
    lane.count++;
    const job = lane.tail.then(async () => {
      let retriedConnection = false;
      let rateLimitAttempts = 0;
      for (;;) {
        const wait = lane.readyAt - now();
        if (wait > 30000) throw limited();
        if (wait > 0) await sleep(wait);
        lane.readyAt = now() + interval;
        let response;
        try {
          response = await request();
        } catch (error) {
          if (!error.retryBeforeSend || retriedConnection) throw error;
          retriedConnection = true;
          continue;
        }
        if (response.status !== 429) return consume(response);
        const cooldown = retryDelay(response.headers.get('Retry-After'), 5000 * 2 ** rateLimitAttempts, now());
        lane.readyAt = Math.max(lane.readyAt, now() + cooldown);
        await response.body?.cancel().catch(() => {});
        if (++rateLimitAttempts > 2) throw limited();
      }
    });
    lane.tail = job.catch(() => {}).finally(() => { lane.count--; });
    return job;
  };
}


