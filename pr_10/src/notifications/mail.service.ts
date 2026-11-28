import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: config.get<string>('SMTP_HOST') ?? 'localhost',
      port: Number(config.get<string>('SMTP_PORT') ?? 1025),
      ignoreTLS: true,
    });
    this.from = config.get<string>('MAIL_FROM') ?? '"Bistro" <no-reply@bistro.local>';
  }

  async sendNotificationEmail(to: string, subject: string, html: string): Promise<string> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      html,
    });

    this.logger.log(`Лист успішно надіслано на ${to} (Message ID: ${info.messageId})`);
    return info.messageId;
  }
}
