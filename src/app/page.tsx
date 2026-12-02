import { Brand, Ribbon } from "@/components/Brand";
import { LoginForm } from "@/components/LoginForm";

export default function Home() {
  return (
    // h-dvh + m-auto centres the content on one screen; overflow-y-auto is only a safety net for tiny screens.
    <main className="relative flex h-dvh flex-col overflow-x-clip overflow-y-auto px-3 py-3 md:px-8 md:py-4 xl:pl-[5.5vw] home-shell">
      <Ribbon />
      <div className="relative z-10 m-auto w-full max-w-[67.5rem] xl:max-w-[76rem]">
        {/* Like the design reference: the logo sits a little inside the card's left edge, with clear space above the card. */}
        <header className="relative z-10 mb-3 md:mb-4 md:pl-4 xl:mb-5 xl:pl-[2.4rem]">
          <Brand />
        </header>
        <LoginForm />
      </div>
    </main>
  );
}
