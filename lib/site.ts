/** 公开雷达的唯一生产域名。更换域名时改这里，并同步 lib/local-apply/cloud-pull.ts 的白名单字面量。 */
export const SITE_HOST = "radar.offer.gripe";
export const SITE_ORIGIN = `https://${SITE_HOST}`;
