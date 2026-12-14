export const dynamic = "force-dynamic";
import "@fontsource-variable/inter";
import "./style.css";
export const metadata = {
  title: "My Proxy Manager",
  description: "Private proxy inventory and monitoring",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
