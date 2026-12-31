export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'CHGPS — College Hostel Gate Pass API',
    version: '0.3.0',
    description:
      'Phase 3 Admin Backend Prerequisites, Gate Pass Engine (8-state FSM, HMAC-SHA256 dual-phase QR), Socket.IO Realtime, Expo Push & Scheduler for CHGPS. Admin-provisioned accounts only; no public registration.',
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
    '/api/v1/admin/hostels': {
      get: {
        summary: 'List hostels with occupancy summary',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Hostel list' } },
      },
      post: {
        summary: 'Create hostel',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Hostel created' } },
      },
    },
    '/api/v1/admin/hostels/{id}': {
      patch: {
        summary: 'Update or safely deactivate hostel',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Hostel updated' },
          '409': { description: 'Deactivation blocked' },
        },
      },
    },
    '/api/v1/admin/hostels/{hostelId}/blocks': {
      get: {
        summary: 'List blocks in hostel',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Block list' } },
      },
      post: {
        summary: 'Create block in hostel',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Block created' } },
      },
    },
    '/api/v1/admin/blocks/{id}': {
      patch: {
        summary: 'Update or deactivate block',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Block updated' } },
      },
    },
    '/api/v1/admin/blocks/{blockId}/rooms': {
      get: {
        summary: 'List rooms in block',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Room list' } },
      },
      post: {
        summary: 'Create room in block',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Room created' } },
      },
    },
    '/api/v1/admin/rooms/{id}': {
      patch: {
        summary: 'Update room capacity/details or deactivate empty room',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Room updated' } },
      },
    },
    '/api/v1/admin/users': {
      get: {
        summary: 'List/search provisioned users',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Paginated users (redacted)' } },
      },
      post: {
        summary: 'Provision new user account (Argon2id)',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'User created' } },
      },
    },
    '/api/v1/admin/users/{id}': {
      patch: {
        summary:
          'Update user status/role/profile (prevents last admin lockout; revokes sessions on deactivation)',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'User updated' },
          '409': { description: 'Last active admin lockout prevented' },
        },
      },
    },
    '/api/v1/admin/allocations': {
      get: {
        summary: 'List paginated student allocations',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Allocations list' } },
      },
      post: {
        summary: 'Allocate student to room atomically inside Replica Set transaction',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: {
          '201': { description: 'Allocation created' },
          '503': { description: 'Replica Set required' },
        },
      },
    },
    '/api/v1/admin/allocations/reassign': {
      post: {
        summary:
          'Reassign student room atomically inside Replica Set transaction (blocked while outside)',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Student reassigned' } },
      },
    },
    '/api/v1/admin/allocations/{id}/release': {
      post: {
        summary: 'Release active student allocation and decrement room occupancy',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Allocation released' } },
      },
    },
    '/api/v1/admin/warden-assignments': {
      get: {
        summary: 'List active warden assignments',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Assignments list' } },
      },
      post: {
        summary: 'Assign warden to hostel',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Warden assigned' } },
      },
    },
    '/api/v1/admin/warden-assignments/{id}': {
      delete: {
        summary: 'Soft-unassign warden from hostel',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Warden unassigned' } },
      },
    },
    '/api/v1/admin/rules': {
      get: {
        summary: 'Get global or hostel-specific GatePassRule',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Effective rule' } },
      },
      put: {
        summary: 'Upsert global or hostel-specific GatePassRule',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Rule updated' } },
      },
    },
    '/api/v1/admin/reports/summary': {
      get: {
        summary: 'Aggregated occupancy, pass status/type, and late return summary report',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Summary report' } },
      },
    },
    '/api/v1/admin/audit-logs': {
      get: {
        summary: 'Query paginated, redacted immutable AuditLog trail',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Paginated audit logs' } },
      },
    },
    '/api/v1/gate-passes': {
      post: {
        summary: 'Submit Outing/Leave/Emergency gate pass request (STUDENT)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: {
          '201': { description: 'Pass created (PENDING)' },
          '409': { description: 'Active/overlap/blackout conflict' },
          '422': { description: 'Rule violation or no allocation' },
        },
      },
    },
    '/api/v1/gate-passes/my': {
      get: {
        summary: 'List authenticated student gate passes',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Paginated passes' } },
      },
    },
    '/api/v1/gate-passes/warden/queue': {
      get: {
        summary: 'Pending approval queue scoped to assigned hostels (EMERGENCY prioritized)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Pending queue' } },
      },
    },
    '/api/v1/gate-passes/rules': {
      get: {
        summary: 'Read applicable curfew and limit rule for current user',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Applicable gate pass rule' },
          '403': { description: 'Forbidden for guard' },
        },
      },
    },
    '/api/v1/gate-passes/warden/history': {
      get: {
        summary: 'Historical scoped passes for assigned hostels',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Scoped pass history' } },
      },
    },
    '/api/v1/gate-passes/warden/outside': {
      get: {
        summary: 'Track CHECKED_OUT and OVERDUE students in scope',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Outside list' } },
      },
    },
    '/api/v1/gate-passes/verify-scan': {
      post: {
        summary: 'Atomic, idempotent purpose-bound HMAC-SHA256 QR verification (SECURITY_GUARD)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Verified EXIT/ENTRY or idempotent replay' },
          '409': { description: 'Duplicate/wrong phase' },
          '410': { description: 'Departure expired' },
        },
      },
    },
    '/api/v1/gate-passes/guard/lookup': {
      get: {
        summary: 'Redacted student lookup by institutionalId (SECURITY_GUARD)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Masked student and active passes' } },
      },
    },
    '/api/v1/gate-passes/guard/movements': {
      get: {
        summary: 'Redacted recent gate movements and active outside count (SECURITY_GUARD)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Masked movements' } },
      },
    },
    '/api/v1/gate-passes/{id}': {
      get: {
        summary: 'Get pass details (STUDENT owner receives active phase QR token)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'GatePass details' },
          '403': { description: 'Forbidden scope' },
        },
      },
    },
    '/api/v1/gate-passes/{id}/cancel': {
      post: {
        summary: 'Cancel PENDING or un-exited APPROVED pass (STUDENT owner)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Pass cancelled' } },
      },
    },
    '/api/v1/gate-passes/{id}/approve': {
      post: {
        summary: 'Approve PENDING pass in assigned hostel and issue dual-phase nonces (WARDEN)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Pass approved' } },
      },
    },
    '/api/v1/gate-passes/{id}/reject': {
      post: {
        summary: 'Reject PENDING pass with mandatory reason (WARDEN)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Pass rejected' } },
      },
    },
    '/api/v1/gate-passes/{id}/extend': {
      post: {
        summary: 'Extend approved/outside return time with audit trail (WARDEN)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Pass extended' } },
      },
    },
    '/api/v1/gate-passes/{id}/manual-verify': {
      post: {
        summary:
          'Audited manual fallback gate verification enforcing full FSM rules (SECURITY_GUARD)',
        tags: ['GatePasses'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Manual verification recorded' } },
      },
    },
    '/api/v1/me/profile': {
      patch: {
        summary: 'Update permitted self-contact fields',
        tags: ['Profile & Notifications'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Profile updated' } },
      },
    },
    '/api/v1/me/devices': {
      post: {
        summary: 'Register Android Expo push token',
        tags: ['Profile & Notifications'],
        security: [{ bearerAuth: [] }],
        responses: { '201': { description: 'Device token registered' } },
      },
    },
    '/api/v1/me/devices/{token}': {
      delete: {
        summary: 'Unregister own Expo push token',
        tags: ['Profile & Notifications'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Device token unregistered' } },
      },
    },
    '/api/v1/me/notifications': {
      get: {
        summary: 'List paginated user notifications and unreadCount',
        tags: ['Profile & Notifications'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Notifications list' } },
      },
    },
    '/api/v1/me/notifications/read-all': {
      patch: {
        summary: 'Mark all notifications as read',
        tags: ['Profile & Notifications'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Marked read' } },
      },
    },
    '/api/v1/me/notifications/{id}/read': {
      patch: {
        summary: 'Mark single owned notification as read',
        tags: ['Profile & Notifications'],
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Notification read' } },
      },
    },
  },
} as const;
