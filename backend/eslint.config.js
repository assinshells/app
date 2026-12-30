import js from "@eslint/js";
import globals from "globals";

const restrict = (files, group, message) => ({
  files: [files],
  rules: { "no-restricted-imports": ["error", { patterns: [{ group, message }] }] },
});

export default [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  // Межі шарів: порушення ламає CI.
  restrict("src/modules/*/domain/**", [
    "**/config/**", "**/repositories/**", "**/services/**", "**/sockets/**",
    "express", "socket.io", "redis", "pg",
  ], "domain — лише чисті правила"),
  restrict("src/modules/*/application/**", [
    "**/sockets/**", "**/controllers/**", "express", "socket.io",
  ], "сценарії не залежать від транспорту"),
  restrict("src/{controllers,services}/**", ["**/*.socket.js"], "бізнес-правила не беруться з сокет-обробників"),
  {
    ignores: ["node_modules/", "dist/"],
  },
];
