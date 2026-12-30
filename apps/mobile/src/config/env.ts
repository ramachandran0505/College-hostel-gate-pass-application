export const MOBILE_ENV = {
  apiBaseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000/api/v1',
};

export function getApiRootUrl(apiBaseUrl: string = MOBILE_ENV.apiBaseUrl): string {
  return apiBaseUrl.replace(/\/api\/v1\/?$/, '');
}
