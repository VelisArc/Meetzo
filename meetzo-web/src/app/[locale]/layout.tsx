import LocalizedDocument, {
  generateStaticParams as localeParams,
  metadata as localeMetadata,
  viewport as localeViewport,
  type LocalizedDocumentProps,
} from "@/components/LocalizedDocument";

export const metadata = localeMetadata;
export const viewport = localeViewport;
export const generateStaticParams = localeParams;

export default function Layout(props: LocalizedDocumentProps) {
  return <LocalizedDocument {...props} />;
}
