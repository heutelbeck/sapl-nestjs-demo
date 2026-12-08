import { readFileSync } from 'node:fs';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SaplModule, type SealingKey } from '@sapl/nestjs';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { ConstraintDemoController } from './constraint-demo.controller';
import { AppService } from './app.service';
import { PatientService } from './patient.service';
import { LogAccessHandler } from './handlers/log-access.handler';
import { AuditTrailHandler } from './handlers/audit-trail.handler';
import { RedactFieldsHandler } from './handlers/redact-fields.handler';
import { ClassificationFilterHandler } from './handlers/classification-filter.handler';
import { InjectTimestampHandler } from './handlers/inject-timestamp.handler';
import { CapTransferHandler } from './handlers/cap-transfer.handler';
import { NotifyOnErrorHandler } from './handlers/notify-on-error.handler';
import { EnrichErrorHandler } from './handlers/enrich-error.handler';
import { StreamingDemoController } from './streaming-demo.controller';
import { StreamingDemoService } from './streaming-demo.service';
import { LogStreamEventHandler } from './handlers/log-stream-event.handler';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [
        '.env.local',
        `.env.${process.env.NODE_ENV || 'development'}`,
        '.env',
      ],
    }),
    AuthModule,
    SaplModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => {
        const transport = config.get<'http' | 'rsocket'>('SAPL_TRANSPORT', 'http');
        const baseUrl = config.get('SAPL_PDP_URL', 'http://localhost:8443');
        // The public X25519 key of the PDP. The client seals the secrets of
        // every subscription to it, so the bearer token the export endpoints
        // forward can be read by the PDP alone.
        const sealingKeyFile = config.get<string>(
          'SAPL_PDP_SECRETS_SEALING_KEY_FILE',
          'keys/demo-pdp.pub.jwk',
        );
        return {
          transport,
          baseUrl,
          rsocketHost: config.get('SAPL_PDP_RSOCKET_HOST'),
          rsocketPort: config.get<number>('SAPL_PDP_RSOCKET_PORT'),
          secretsSealingKey: JSON.parse(
            readFileSync(sealingKeyFile, 'utf8'),
          ) as SealingKey,
          // DEMO SHORTCUT: the node of this demo listens without TLS on
          // localhost. The client refuses such a connection unless this is
          // set, and warns at the start. A real deployment uses TLS and
          // leaves this out.
          allowInsecureConnections: true,
        };
      },
      inject: [ConfigService],
    }),
  ],
  controllers: [
    AppController,
    ConstraintDemoController,
    StreamingDemoController,
  ],
  providers: [
    AppService,
    PatientService,
    LogAccessHandler,
    AuditTrailHandler,
    RedactFieldsHandler,
    ClassificationFilterHandler,
    InjectTimestampHandler,
    CapTransferHandler,
    NotifyOnErrorHandler,
    EnrichErrorHandler,
    StreamingDemoService,
    LogStreamEventHandler,
  ],
})
export class AppModule {}
