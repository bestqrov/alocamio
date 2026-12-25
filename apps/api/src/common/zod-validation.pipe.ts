import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Validates and normalises input with a shared Zod schema. Unknown fields are rejected by `.strict()` schemas. */
export class ZodValidationPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown) {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'validation_failed',
        issues: result.error.issues.map((i) => ({ path: i.path.join('.'), code: i.message })),
      });
    }
    return result.data as T['_output'];
  }
}
