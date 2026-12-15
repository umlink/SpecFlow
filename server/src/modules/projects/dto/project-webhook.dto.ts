import { z } from 'zod';

export const webhookProvider = z.enum(['wecom', 'feishu']);
export const deliveryResult = z.enum(['accepted', 'rejected', 'unknown', 'unavailable']);
export type DeliveryResult = z.infer<typeof deliveryResult>;

// Match the complete, canonical HTTPS address. No redirects, additional parameters or userinfo.
export function providerOf(url: string) {
  if (/^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[a-zA-Z0-9_-]+$/.test(url))
    return 'wecom';
  if (/^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9_-]+$/.test(url))
    return 'feishu';
  return null;
}
const version = z.number().int().nonnegative();
const webhookUrl = z
  .string()
  .trim()
  .max(512)
  .refine((value) => providerOf(value) !== null, '请输入有效的企业微信或飞书机器人地址')
  .optional();
export const testProjectWebhook = z.strictObject({ version, webhookUrl });
export const updateProjectWebhook = testProjectWebhook.extend({ enabled: z.boolean() });
export const projectWebhookResponse = z.strictObject({
  version,
  enabled: z.boolean(),
  available: z.boolean(),
  provider: webhookProvider.nullable(),
  lastDelivery: deliveryResult.nullable(),
  lastDeliveryAt: z.iso.datetime().nullable(),
});
export const webhookTestResponse = z.strictObject({ result: deliveryResult });
