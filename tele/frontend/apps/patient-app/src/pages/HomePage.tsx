// apps/patient-app/src/pages/HomePage.tsx
// DESIGN.md §5, §6, §7, §7b — mobile-first, token only, no horizontal scroll.
import { Link } from "react-router-dom";
import { useAuthStore } from "@app/api-client";
import { Button, Card, CardContent } from "@app/ui";
import { HomeImage } from "../components/HomeImage";
import { HOME_CONTENT } from "../content/homeContent";
import teamImg from "../assets/home/team.jpg";
import examImg from "../assets/home/exam.jpg";

export default function HomePage() {
  const { user } = useAuthStore();

  const firstName = user?.full_name
    ? user.full_name.trim().split(/\s+/).at(-1) // lấy tên đơn cuối cùng (thường là tên)
    : null;
  const greeting = firstName ? `Xin chào, ${firstName}` : "Xin chào";

  return (
    <div className="flex flex-col gap-8 pb-2">
      {/* ── HERO ─────────────────────────────────────────────────────────── */}
      <section aria-labelledby="hero-heading">
        {/* Mobile: ảnh trên, chữ dưới | Desktop: 2 cột */}
        <div className="flex flex-col gap-6 md:grid md:grid-cols-2 md:items-center md:gap-12">
          {/* Ảnh — mobile hiện trên */}
          <div
            className="order-first md:order-last w-full overflow-hidden rounded-[var(--radius)]"
            style={{ aspectRatio: "16/10" }}
          >
            <HomeImage
              src={teamImg}
              alt={HOME_CONTENT.hero.teamImageAlt}
              priority
              className="w-full h-full"
            />
          </div>

          {/* Chữ + CTA */}
          <div className="flex flex-col gap-4">
            <p className="text-sm font-medium text-[hsl(var(--primary))]">
              {greeting}
            </p>
            <h1
              id="hero-heading"
              className="text-2xl font-semibold text-foreground leading-snug"
            >
              {HOME_CONTENT.hero.heading}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {HOME_CONTENT.hero.body}
            </p>
            <div className="pt-2">
              <Button asChild className="w-full md:w-auto min-h-[44px] px-6">
                <Link to="/book">{HOME_CONTENT.hero.cta}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* ── GIỚI THIỆU ───────────────────────────────────────────────────── */}
      <section aria-labelledby="intro-heading">
        <Card>
          <CardContent className="p-4 md:p-6">
            <div className="flex flex-col gap-6 md:grid md:grid-cols-2 md:items-center md:gap-10">
              {/* Ảnh — mobile hiện trên */}
              <div
                className="w-full overflow-hidden rounded-[var(--radius)]"
                style={{ aspectRatio: "4/3" }}
              >
                <HomeImage
                  src={examImg}
                  alt={HOME_CONTENT.intro.examImageAlt}
                  className="w-full h-full"
                />
              </div>

              {/* Chữ */}
              <div className="flex flex-col gap-3">
                <h2
                  id="intro-heading"
                  className="text-base font-semibold text-foreground"
                >
                  {HOME_CONTENT.intro.heading}
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {HOME_CONTENT.intro.body}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
