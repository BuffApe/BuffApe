import { defineModule } from '@buffcore/server';
import { AuditLog } from './entities.ts';
import migrations from './migrations/index.ts';
import { auditPrivacy } from './privacy.ts';
import { routes } from './routes.ts';
import { recordAudit } from './service.ts';

export default defineModule({
  key: 'audit',
  description:
    'One audit log: every operator write, every action an AI agent takes, every write through a machine credential, and a short named list of sensitive reads.',
  entities: [AuditLog],
  migrations,
  routes,
  hooks: { 'server.audit': recordAudit },
  contributes: auditPrivacy,
});
