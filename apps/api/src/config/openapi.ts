export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'CHGPS — College Hostel Gate Pass API',
    version: '0.1.0',
    description:
      'Phase 1 API foundation for the College Hostel Gate Pass Application (CHGPS). Full domain endpoints are implemented in Phases 2 and 3.',
  },
  servers: [{ url: '/', description: 'Local API server' }],
  paths: {
    '/health': {
      get: {
        summary: 'Liveness and MongoDB readiness check',
        tags: ['System'],
        responses: {
          '200': {
            description: 'Service is healthy and connected to MongoDB',
          },
          '503': {
            description: 'MongoDB is disconnected or unreachable',
          },
        },
      },
    },
    '/api/v1': {
      get: {
        summary: 'API v1 metadata',
        tags: ['System'],
        responses: {
          '200': {
            description: 'API version metadata',
          },
        },
      },
    },
  },
} as const;
