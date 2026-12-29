import { redisClient } from "../config/redis.js";
import { ToxicityRepository } from "../repositories/toxicity.repository.js";
import { createToxicity } from "./toxicity.service.js";

export const Toxicity = createToxicity(redisClient, ToxicityRepository);
