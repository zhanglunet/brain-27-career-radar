import type { Metadata } from "next";
import "./globals.css";
import GlobalSearch from "./GlobalSearch";
import MobileNavigation from "./MobileNavigation";
import { SITE_ORIGIN } from "../lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "BRAIN / 27｜脑科学与 AI 机会雷达",
  description: "面向 2027 实验心理学硕士的博士、全奖、科研助理、高校研究岗位与校招机会清单。",
  openGraph: {
    title: "BRAIN / 27｜学术机会雷达",
    description: "双语论文、顶尖导师、研究方向、截止日期与全球学术机会。",
    url: SITE_ORIGIN,
    siteName: "BRAIN / 27",
    locale: "zh_CN",
    type: "website",
    images: [{ url: "/og.png", width: 1731, height: 909, alt: "BRAIN / 27 学术机会雷达" }],
  },
  twitter: { card: "summary_large_image", title: "BRAIN / 27｜学术机会雷达", description: "论文、导师、机会与截止日期一站式跟踪。", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}<GlobalSearch/><MobileNavigation/></body></html>;
}
