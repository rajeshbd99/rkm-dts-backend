/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.ts', '!src/server.ts'],
  moduleNameMapper: {
    '^#zlib$': '<rootDir>/node_modules/unicode-trie/lib/zlib/node.js',
  },
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
    '^.+\\.m?js$': '<rootDir>/jest.esm-transformer.js',
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(fontkit|pdfkit|linebreak|unicode-properties|unicode-trie|fflate|dfa|restructure|@swc/helpers)/)',
  ],
};
