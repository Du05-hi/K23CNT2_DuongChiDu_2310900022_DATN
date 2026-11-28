import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/services/kpiEngine.ts',
        'src/services/payrollEngine.ts',
        'src/services/schedulingService.ts',
        'src/services/riskScoreService.ts',
        'src/services/evmService.ts',
      ],
    },
  },
});
