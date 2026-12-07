/** Native Vidrift appearance and download controls for the clean player. */
export function withVidriftInterface(streamUrl: string, phone: boolean): string {
  const url = new URL(streamUrl);
  url.searchParams.set("uiScale", phone ? "1" : "1.2");
  url.searchParams.set("caps", "0");
  url.searchParams.set("font", "Inter");
  url.searchParams.set("download", "1");
  return url.toString();
}
