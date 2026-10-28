import { HttpException } from '@nestjs/common';

export class BusinessError extends HttpException {
  constructor(status: number, code: string, detail = 'The operation is not allowed.') {
    super({ code, detail }, status);
  }
}
