import { Global, Module } from '@nestjs/common';
import { InAppChannel } from './in-app.channel.js';
import { MessagingService } from './messaging.service.js';
import { InboxController } from './inbox.controller.js';
import { MESSAGING_CHANNELS } from './messaging-channel.js';

@Global()
@Module({
  controllers: [InboxController],
  providers: [
    InAppChannel,
    {
      provide: MESSAGING_CHANNELS,
      useFactory: (inApp: InAppChannel) => [inApp],
      inject: [InAppChannel],
    },
    MessagingService,
  ],
  exports: [MessagingService],
})
export class MessagingModule {}
