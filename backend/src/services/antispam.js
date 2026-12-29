import { redisClient } from "../config/redis.js";
import { createAntiSpam } from "./antispam.service.js";

export const AntiSpam = createAntiSpam(redisClient);
