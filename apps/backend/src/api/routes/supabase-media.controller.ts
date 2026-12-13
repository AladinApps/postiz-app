import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SupabaseStorage } from '@gitroom/nestjs-libraries/upload/supabase.storage';

@Controller('/supabase-media')
export class SupabaseMediaController {
  @Get('/:encoded/:signature/:filename')
  async download(
    @Param('encoded') encoded: string,
    @Param('signature') signature: string,
    @Param('filename') filename: string,
    @Res() response: Response
  ) {
    if (process.env.STORAGE_PROVIDER !== 'supabase') throw new NotFoundException();
    const storage = new SupabaseStorage();
    try {
      const url = `${process.env.FRONTEND_URL}/api/supabase-media/${encoded}/${signature}/${filename}`;
      const signed = await storage.signDownloadUrl(url);
      response.setHeader('Cache-Control', 'private, no-store');
      response.redirect(302, signed);
    } catch {
      throw new NotFoundException();
    }
  }
}
