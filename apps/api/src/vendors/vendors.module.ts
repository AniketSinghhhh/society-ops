import { Global, Module } from '@nestjs/common';
import { VendorsController } from './vendors.controller.js';
import { VendorsService } from './vendors.service.js';
import { VendorUpdateParserService } from './vendor-update-parser.service.js';

@Global()
@Module({
  controllers: [VendorsController],
  providers: [VendorsService, VendorUpdateParserService],
  exports: [VendorUpdateParserService],
})
export class VendorsModule {}
