import LocalizedDocument, {
  generateStaticParams as localeParams,
  metadata as localeMetadata,
  viewport as localeViewport,
  type LocalizedDocumentProps,
} from "@/components/LocalizedDocument";
import WebsiteAds from "@/components/WebsiteAds";

export const metadata = localeMetadata;
export const viewport = localeViewport;
export const generateStaticParams = localeParams;

// A separate root layout clears the ad runtime before users enter app screens.
export default function PublicContentLayout(props: LocalizedDocumentProps) {
  return <LocalizedDocument {...props} advertising={<WebsiteAds />} />;
}
