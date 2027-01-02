export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  // The dot field is mounted once, globally, in the root layout. This group
  // must stay transparent so it shows through — no bg-background here.
  return <div className="relative z-10 min-h-screen">{children}</div>;
}
