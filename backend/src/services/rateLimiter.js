// Token bucket у Redis: burst запитів одразу, далі refill за секунду.
// Скрипт атомарний і бере час із Redis, тому інстанси не розходяться.
const SCRIPT = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local burst, refill = tonumber(ARGV[1]), tonumber(ARGV[2])
local state = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local at = tonumber(state[2]) or now
local tokens = math.min(burst, (tonumber(state[1]) or burst) + math.max(0, now - at) / 1000 * refill)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'at', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(burst / refill * 1000))
return allowed
`;

export function createRateLimiter(redis) {
  return {
    async allow(key, { burst, refill }) {
      const res = await redis.eval(SCRIPT, {
        keys: [`rl:${key}`],
        arguments: [String(burst), String(refill)],
      });
      return Number(res) === 1;
    },
  };
}
