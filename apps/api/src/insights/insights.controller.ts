import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { InsightsService } from './insights.service.js';

@Controller('insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get('latest')
  latest() {
    return this.insights.latest();
  }

  /** Live numbers without writing a report (no LLM call). */
  @Get('live')
  live() {
    return this.insights.compute();
  }

  @Post('run')
  @HttpCode(200)
  run() {
    return this.insights.run('manual');
  }
}
