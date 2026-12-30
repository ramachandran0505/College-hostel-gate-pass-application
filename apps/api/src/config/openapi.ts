export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'CHGPS — College Hostel Gate Pass API',
    version: '0.2.0',
    description:
      'Phase 2 Database, Authentication & RBAC Foundation for the College Hostel Gate Pass Application (CHGPS). Admin-provisioned accounts only; no public registration.',
  },
  servers: [{ url: '/', description: 'Local API server' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  paths: {
    '/health': {
      get: {
        summary: 'Liveness and MongoDB readiness check',
        tags: ['System'],
        responses: {
          '200': { description: 'Service is healthy and connected to MongoDB' },
          '503': { description: 'MongoDB is disconnected or unreachable' },
        },
      },
    },
    '/api/v1': {
      get: {
        summary: 'API v1 metadata',
        tags: ['System'],
        responses: {
          '200': { description: 'API version metadata' },
        },
      },
    },
    '/api/v1/auth/login': {
      post: {
        summary: 'Authenticate admin-provisioned account with email or institutionalId',
        tags: ['Auth'],
        responses: {
          '200': { description: 'JWT access token, rotating refresh token, and user profile' },
          '401': { description: 'Generic invalid credentials error' },
          '422': { description: 'Zod validation error' },
          '429': { description: 'Login rate limit exceeded' },
        },
      },
    },
    '/api/v1/auth/refresh': {
      post: {
        summary: 'Atomically rotate refresh token and detect token family reuse',
        tags: ['Auth'],
        responses: {
          '200': { description: 'Rotated access and refresh token pair' },
          '401': { description: 'Invalid, expired, or reused refresh token' },
          '403': { description: 'User account inactive/suspended' },
        },
      },
    },
    '/api/v1/auth/logout': {
      post: {
        summary: 'Revoke current device refresh token',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Current session logged out' } },
      },
    },
    '/api/v1/auth/logout-all': {
      post: {
        summary: 'Increment tokenVersion and revoke all active sessions for user',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'All sessions revoked' } },
      },
    },
    '/api/v1/auth/change-password': {
      post: {
        summary: 'Change current or temporary password and revoke prior sessions',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Password updated and fresh token pair issued' },
          '401': { description: 'Current password incorrect' },
        },
      },
    },
    '/api/v1/auth/me': {
      get: {
        summary: 'Get authenticated user profile and allocation/warden scope',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Authenticated user profile' },
          '401': { description: 'Missing or invalid access token' },
          '403': { description: 'Account suspended/inactive' },
        },
      },
    },
    '/api/v1/rbac/admin-only': {
      get: {
        summary: 'RBAC verification probe requiring ADMIN role',
        tags: ['RBAC'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Authorized' }, '403': { description: 'Forbidden' } },
      },
    },
    '/api/v1/rbac/students/{studentId}/scope': {
      get: {
        summary: 'RBAC ownership probe requiring self STUDENT or ADMIN',
        tags: ['RBAC'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Authorized' }, '403': { description: 'Forbidden' } },
      },
    },
    '/api/v1/rbac/hostels/{hostelId}/warden-scope': {
      get: {
        summary: 'RBAC hostel scope probe requiring assigned WARDEN or ADMIN',
        tags: ['RBAC'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Authorized' },
          '403': { description: 'Forbidden hostel scope' },
        },
      },
    },
    '/api/v1/rbac/guard/gate-context': {
      post: {
        summary: 'Campus-wide SECURITY_GUARD verification probe requiring valid gateId',
        tags: ['RBAC'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Authorized with gateId attribution' },
          '403': { description: 'Forbidden' },
        },
      },
    },
  },
} as const;
