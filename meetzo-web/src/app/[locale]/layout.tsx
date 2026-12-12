import LocalizedDocument, {
  generateStaticParams as localeParams,
  metadata as localeMetadata,
  viewport as localeViewport,
  type LocalizedDocumentProps,
} from "@/components/LocalizedDocument";
import SessionQueryProvider from "@/components/SessionQueryProvider";

export const metadata = localeMetadata;
export const viewport = localeViewport;
export const generateStaticParams = localeParams;

export default function Layout({ children, params }: LocalizedDocumentProps) {
  return (
    <LocalizedDocument params={params}>
      <SessionQueryProvider>{children}</SessionQueryProvider>
    </LocalizedDocument>
  );
}
