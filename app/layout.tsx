export const dynamic = "force-dynamic";
import "@fontsource-variable/inter";
import { headers } from "next/headers";
import "./style.css";

export const metadata = {
  title: "My Proxy Manager",
  description: "Private proxy inventory and monitoring",
};

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const csp = (await headers()).get("content-security-policy") || "";
  const nonce = /nonce-([^']+)/.exec(csp)?.[1];
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {nonce && (
          <script
            nonce={nonce}
            dangerouslySetInnerHTML={{
              __html:
                'try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;}catch(e){}',
            }}
          />
        )}
      </head>
      <body>{children}</body>
    </html>
  );
}
