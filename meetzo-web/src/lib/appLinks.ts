export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=online.meetzo.app&pcampaignid=web_share";

export function buildInviteShareText(code: string, prefix?: string): string {
  const lead = prefix || `Join me on Meetzo! Use my invite code ${code}`;
  return `${lead}\nDownload Meetzo on Google Play: ${PLAY_STORE_URL}`;
}
