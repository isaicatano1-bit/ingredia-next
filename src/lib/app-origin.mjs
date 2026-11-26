const publicUrl = /^https?:\/\/(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::[0-9]{1,5})?\/?$/i;

/**
 * @param {string | undefined} value
 * @param {boolean} requireHttps
 * @returns {URL | null}
 */
export function parseAppOrigin(value, requireHttps = false) {
  if (!value || !publicUrl.test(value)) return null;
  try {
    const url = new URL(value);
    return requireHttps && url.protocol !== "https:" ? null : url;
  } catch {
    return null;
  }
}
