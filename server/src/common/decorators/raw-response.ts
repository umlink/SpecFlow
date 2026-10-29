import { SetMetadata } from '@nestjs/common';

export const RAW_RESPONSE = 'rawResponse';

/** Marks handlers/classes whose success body must not be wrapped (probes, streams). */
export const RawResponse = () => SetMetadata(RAW_RESPONSE, true);
