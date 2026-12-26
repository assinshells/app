import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { connectTestRedis, skipRedis } from "./helpers/infra.js";

let redisMod;
let QuizService;
let UserRepository;
let QUIZ_QUESTIONS;
let QUIZ_ROOM;
let START;

const io = { to: () => ({ emit() {} }) }; // бот-ведучого в тесті немає — say() нічого не розсилає

before(async () => {
  if (skipRedis) return;
  redisMod = await connectTestRedis();
  ({ QuizService } = await import("../src/services/quiz.service.js"));
  ({ UserRepository } = await import("../src/repositories/user.repository.js"));
  ({ QUIZ_QUESTIONS } = await import("../src/quiz/questions.data.js"));
  ({ QUIZ_ROOM } = await import("../src/constants/quiz.constants.js"));
  START = "!викторина";
});
after(async () => {
  if (redisMod) await redisMod.disconnectRedis();
});

const say = (userId, login, text) =>
  QuizService.handleMessage(io, { room: QUIZ_ROOM, userId, login, text });

test("одночасний !викторина з двох інстансів запускає рівно одне питання", { skip: skipRedis }, async () => {
  await Promise.all([say(1, "a", START), say(2, "b", START), say(3, "c", START)]);
  const raw = await redisMod.redisClient.get("quiz:current");
  assert.ok(raw, "питання активне");
  const { index } = JSON.parse(raw);
  assert.ok(QUIZ_QUESTIONS[index]);
});

test("правильну відповідь двох користувачів одночасно нараховано один раз", { skip: skipRedis }, async () => {
  const { index } = JSON.parse(await redisMod.redisClient.get("quiz:current"));
  const answer = QUIZ_QUESTIONS[index].answers[0];

  let awarded = [];
  const original = UserRepository.addPoints;
  UserRepository.addPoints = async (userId) => {
    awarded.push(userId);
    return 1;
  };
  try {
    await Promise.all([say(10, "x", answer), say(11, "y", answer), say(12, "z", answer)]);
  } finally {
    UserRepository.addPoints = original;
  }

  assert.equal(awarded.length, 1, "бали отримує лише один");
  assert.equal(await redisMod.redisClient.get("quiz:current"), null, "питання закрито");
  assert.ok((await redisMod.redisClient.pTTL("quiz:cooldown")) > 0, "діє пауза");
  assert.deepEqual(await redisMod.redisClient.sMembers("quiz:solved"), [String(index)]);
});

test("під час паузи нове питання не стартує", { skip: skipRedis }, async () => {
  await say(1, "a", START);
  assert.equal(await redisMod.redisClient.get("quiz:current"), null);
});

test("неправильна відповідь питання не закриває", { skip: skipRedis }, async () => {
  await redisMod.redisClient.del("quiz:cooldown");
  await say(1, "a", START);
  assert.ok(await redisMod.redisClient.get("quiz:current"));
  await say(2, "b", "точно неправильна відповідь 123");
  assert.ok(await redisMod.redisClient.get("quiz:current"));
});
