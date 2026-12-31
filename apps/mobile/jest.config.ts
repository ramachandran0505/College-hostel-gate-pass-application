import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  clearMocks: true,
  moduleNameMapper: {
    '^@chgps/shared$': '<rootDir>/../../packages/shared/src/index.ts',
    '^expo-secure-store$': '<rootDir>/tests/mocks/expoSecureStore.ts',
    '^react-native$': '<rootDir>/tests/mocks/reactNative.ts',
  },
};

export default config;
