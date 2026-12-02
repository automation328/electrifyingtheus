import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  ChevronDown, ChevronLeft, ChevronRight, Pause, Play,
  MapPin, Clock, CalendarDays, ArrowRight, Newspaper, Briefcase, Building2, Calculator, MessageCircle, Map as MapIcon, Car,
} from "lucide-react";
import heroBg from "@/assets/hero-bg.jpg";
import logo from "@/assets/hero-logo.png";
import pumpToPlugFlyer from "@/assets/general-flyer.jpg";
import { type EventItem } from "@/data/events";
import { JOBS, type Job } from "@/data/careers";
import { type BlogPost } from "@/data/blog-posts";
import { useEvents, usePosts } from "@/hooks/use-content";

type Slide =
  | { kind: "brand" }
  | { kind: "event"; data: EventItem }
  | { kind: "career"; data: Job }
  | { kind: "article"; data: BlogPost };

const AUTOPLAY_MS = 6000;

// Each event/career/article slide uses its own exact image; brand uses the
// generic hero backdrop.
const slideBg = (slide: Slide) => (slide.kind === "brand" ? heroBg : slide.data.image);

const HeroSection = () => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // WCAG 2.2.2: a visible control stops the rotation for good (hover/focus
  // pausing alone does not help touch users). Visitors who ask the OS for
  // reduced motion start with it stopped.
  const [stopped, setStopped] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );

  const { events } = useEvents();
  const { posts } = usePosts();

  // Build the deck: brand intro first, then a couple of upcoming events,
  // featured careers, and featured articles. Each slide shows its own image.
  const SLIDES = useMemo<Slide[]>(() => {
    // Show the eMobility Summit as the later event slide (slide 3) — keep it last
    // among the hero events without changing the Featured section's order.
    // The Part 3 webinar is pinned to the first event slide (slide 2), ahead of
    // events that fall sooner. Stable sort keeps everything else in date order.
    const heroEvents = events
      .filter((e) => !e.heroHidden)
      .sort((a, b) => (b.slug === "from-pump-to-plug-part-3" ? 1 : 0) - (a.slug === "from-pump-to-plug-part-3" ? 1 : 0))
      .slice(0, 2)
      .sort(
        (a, b) =>
          (a.slug === "multi-modal-emobility-summit" ? 1 : 0) -
          (b.slug === "multi-modal-emobility-summit" ? 1 : 0),
      );
    return [
      { kind: "brand" },
      ...heroEvents.map((data): Slide => ({ kind: "event", data })),
      // Job/hiring slides hidden for rollout — keep featured events + articles only.
      // ...JOBS.filter((j) => j.featured).slice(0, 2).map((data): Slide => ({ kind: "career", data })),
      ...posts.slice(0, 2).map((data): Slide => ({ kind: "article", data })),
    ];
  }, [events, posts]);
  const count = SLIDES.length;

  const go = useCallback((i: number) => setIndex(((i % count) + count) % count), [count]);
  const next = useCallback(() => go(index + 1), [go, index]);
  const prev = useCallback(() => go(index - 1), [go, index]);

  // Autoplay — pauses on hover/focus.
  useEffect(() => {
    if (paused || stopped || count <= 1) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % count), AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [paused, stopped, count]);

  return (
    <section
      className="relative min-h-screen flex items-center justify-center overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label="Featured events and articles"
    >
      {/* Slides (cross-fade) */}
      {SLIDES.map((slide, i) => {
        const active = i === index;
        // Designed-flyer events show their image bare — no blue overlay, no framed
        // thumbnail — since the flyer carries its own copy. The whole flyer is
        // shown (object-contain, centered) over a blurred fill of itself so it
        // reads in full on a tall hero. Every other slide is unchanged.
        const plain =
          slide.kind === "event" &&
          (slide.data.slug === "from-pump-to-plug" ||
            slide.data.slug === "from-pump-to-plug-part-3" ||
            slide.data.slug === "multi-modal-emobility-summit");
        // "From Pump to Plug" has a dedicated full-flyer asset; other flyer events
        // use their own event image (already the full flyer).
        const flyerSrc =
          slide.kind === "event" && slide.data.slug === "from-pump-to-plug" ? pumpToPlugFlyer : slideBg(slide);
        return (
          <div
            key={i}
            className={`absolute inset-0 transition-opacity duration-700 ease-out ${
              active ? "opacity-100 z-[5]" : "opacity-0 z-0 pointer-events-none"
            }`}
            aria-hidden={!active}
            // inert, not just aria-hidden: a hidden slide's links must not take focus.
            {...(active ? {} : { inert: "" as unknown as boolean })}
          >
            {plain ? (
              // Whole flyer, centered (no crop), over a blurred fill of itself.
              <>
                <img src={flyerSrc} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl" />
                <div className="absolute inset-0 bg-black/40" />
                <img
                  src={flyerSrc}
                  alt={slide.kind === "event" ? slide.data.title : ""}
                  className="absolute inset-0 w-full h-full object-contain"
                  loading={i === 0 ? "eager" : "lazy"}
                />
              </>
            ) : (
              <>
                <img
                  src={slideBg(slide)}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover"
                  width={1920}
                  height={1080}
                  loading={i === 0 ? "eager" : "lazy"}
                />
                <div className="absolute inset-0 bg-gradient-to-b from-primary/80 via-primary/60 to-primary/90" />
              </>
            )}

            <div className={`relative z-10 h-full container flex justify-center text-center px-4 ${plain ? "items-end pb-24" : "items-center"}`}>
              {slide.kind === "brand" && <BrandSlide active={active} />}
              {slide.kind === "event" && <EventSlide event={slide.data} plain={plain} />}
              {slide.kind === "career" && <CareerSlide job={slide.data} />}
              {slide.kind === "article" && <ArticleSlide post={slide.data} />}
            </div>
          </div>
        );
      })}

      {/* Prev / Next */}
      <button
        type="button"
        onClick={prev}
        aria-label="Previous slide"
        className="absolute left-3 md:left-6 top-1/2 -translate-y-1/2 z-20 grid place-items-center w-11 h-11 rounded-full bg-white/15 hover:bg-white/30 text-primary-foreground backdrop-blur border border-white/20 transition-colors"
      >
        <ChevronLeft size={22} />
      </button>
      <button
        type="button"
        onClick={next}
        aria-label="Next slide"
        className="absolute right-3 md:right-6 top-1/2 -translate-y-1/2 z-20 grid place-items-center w-11 h-11 rounded-full bg-white/15 hover:bg-white/30 text-primary-foreground backdrop-blur border border-white/20 transition-colors"
      >
        <ChevronRight size={22} />
      </button>

      {/* Pause / play + dots */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => setStopped((v) => !v)}
          aria-label={stopped ? "Play slideshow" : "Pause slideshow"}
          className="grid place-items-center w-8 h-8 rounded-full bg-white/15 hover:bg-white/30 text-primary-foreground backdrop-blur border border-white/20 transition-colors mr-1"
        >
          {stopped ? <Play size={14} /> : <Pause size={14} />}
        </button>
        {SLIDES.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => go(i)}
            aria-label={`Go to slide ${i + 1}`}
            aria-current={i === index}
            className={`h-2.5 rounded-full transition-all ${
              i === index ? "w-7 bg-primary-foreground" : "w-2.5 bg-primary-foreground/50 hover:bg-primary-foreground/80"
            }`}
          />
        ))}
      </div>

      {/* Scroll indicator */}
      <a href="#dashboard" className="absolute bottom-8 right-6 z-20 animate-float hidden md:block" aria-label="Scroll to content">
        <ChevronDown className="text-primary-foreground" size={28} />
      </a>
    </section>
  );
};

/* ---------------------------------------------------------------- slides */

// Crisp framed thumbnail of the slide's own image — sits over the (blurred,
// gradient-washed) background so the subject reads clearly. Optional date badge
// overlays the top-left corner, matching the Featured Events cards.
const SlideThumb = ({
  src,
  alt,
  badge,
}: {
  src: string;
  alt: string;
  badge?: { month: string; day: string };
}) => (
  <div className="mx-auto mb-6 w-full max-w-sm md:max-w-md">
    <div className="relative aspect-video overflow-hidden rounded-3xl ring-1 ring-white/25 shadow-2xl">
      <img src={src} alt={alt} className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
      {badge && (
        <div className="absolute top-3 left-3 w-14 rounded-2xl bg-white/95 text-center shadow-lg overflow-hidden backdrop-blur">
          <div className="bg-secondary text-primary-foreground text-[9px] font-bold tracking-wider py-0.5">{badge.month}</div>
          <div className="text-foreground text-xl font-bold font-display leading-none py-1">{badge.day}</div>
        </div>
      )}
    </div>
  </div>
);

const BrandSlide = ({ active }: { active: boolean }) => (
  <div className="max-w-6xl mx-auto">
    <img
      src={logo}
      alt="Electrifying the US logo"
      className={`mx-auto w-full max-w-2xl h-auto mb-[50px] drop-shadow-2xl ${active ? "animate-fade-up" : ""}`}
    />
    <p
      className={`text-lg md:text-xl text-primary-foreground max-w-2xl mx-auto mb-10 font-light leading-relaxed ${active ? "animate-fade-up" : ""}`}
      style={{ animationDelay: "0.2s" }}
    >
      Charging the nation toward a sustainable future through clean energy and
      multimodal transportation electrification.
    </p>

    <div className={`flex flex-col sm:flex-row sm:flex-wrap gap-4 justify-center ${active ? "animate-fade-up" : ""}`} style={{ animationDelay: "0.4s" }}>
      <Button asChild variant="hero" size="lg" className="text-base px-6 py-6 rounded-2xl">
        <a href="#agent-chat">
          <MessageCircle className="w-5 h-5" /> EV Advisor 24/7
        </a>
      </Button>
      <Button asChild variant="heroOutline" size="lg" className="btn-cta-pulse text-base px-6 py-6 rounded-2xl bg-primary-foreground/5">
        <Link to="/electricity-vs-gasoline">
          <Calculator className="cta-icon-bob" />
          EV vs Gas Calculator
        </Link>
      </Button>
      <Button asChild variant="green" size="lg" className="text-base px-6 py-6 rounded-2xl">
        <Link to="/rebates-incentives">
          EV Incentives
        </Link>
      </Button>
      <Button asChild size="lg" className="text-base px-6 py-6 rounded-2xl text-white shadow-lg bg-gradient-to-r from-teal-600 to-cyan-700 hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300">
        <Link to="/range-map">
          <MapIcon className="w-5 h-5" /> EV Range Map
        </Link>
      </Button>
      <Button asChild size="lg" className="text-base px-6 py-6 rounded-2xl text-white shadow-lg bg-gradient-to-r from-orange-600 to-orange-700 hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300">
        <Link to="/marketplace">
          <Car className="w-5 h-5" /> EV Marketplace
        </Link>
      </Button>
    </div>
  </div>
);

const EventSlide = ({ event, plain }: { event: EventItem; plain?: boolean }) => {
  // Bare slide: the flyer image carries all the copy — show only the button.
  // Routes to the event's own page (not the external register link).
  if (plain) {
    const btn = (
      <Button variant="green" size="lg" className="text-base px-8 py-6 rounded-2xl shadow-2xl">
        More info <ArrowRight className="w-4 h-4 ml-1" />
      </Button>
    );
    return <Link to={event.slug ? `/events/${event.slug}` : "/events"}>{btn}</Link>;
  }

  return (
    <div className="max-w-3xl mx-auto">
      <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary-foreground/15 text-primary-foreground text-sm font-semibold mb-6 backdrop-blur">
        <CalendarDays className="w-4 h-4" /> Upcoming Event · {event.type}
      </span>

      <SlideThumb src={event.image} alt={event.title} badge={{ month: event.month, day: event.day }} />

      <h2 className="text-3xl md:text-5xl font-bold font-display text-primary-foreground leading-tight mb-4">
        {event.title}
      </h2>

      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-primary-foreground text-sm md:text-base mb-7">
        <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4" /> {event.location}</span>
        <span className="flex items-center gap-1.5"><Clock className="w-4 h-4" /> {event.time}</span>
      </div>

      <Button asChild variant="green" size="lg" className="text-base px-8 py-6 rounded-2xl">
        <Link to={event.slug ? `/events/${event.slug}` : "/events"}>
          {event.slug ? "View Event" : "View Events"} <ArrowRight className="w-4 h-4 ml-1" />
        </Link>
      </Button>
    </div>
  );
};

const CareerSlide = ({ job }: { job: Job }) => (
  <div className="max-w-3xl mx-auto">
    <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary-foreground/15 text-primary-foreground text-sm font-semibold mb-6 backdrop-blur">
      <Briefcase className="w-4 h-4" /> We're Hiring · {job.department}
    </span>

    <SlideThumb src={job.image} alt={job.title} />

    <h2 className="text-3xl md:text-5xl font-bold font-display text-primary-foreground leading-tight mb-4">
      {job.title}
    </h2>

    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-primary-foreground text-sm md:text-base mb-7">
      <span className="flex items-center gap-1.5"><Building2 className="w-4 h-4" /> {job.company}</span>
      <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4" /> {job.location}</span>
      <span className="flex items-center gap-1.5"><Clock className="w-4 h-4" /> {job.type}</span>
    </div>

    <Button asChild variant="green" size="lg" className="text-base px-8 py-6 rounded-2xl">
      <Link to="/careers">
        View Careers <ArrowRight className="w-4 h-4 ml-1" />
      </Link>
    </Button>
  </div>
);

const ArticleSlide = ({ post }: { post: BlogPost }) => (
  <div className="max-w-3xl mx-auto">
    <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary-foreground/15 text-primary-foreground text-sm font-semibold mb-6 backdrop-blur">
      <Newspaper className="w-4 h-4" /> Featured Article · {post.category}
    </span>

    <SlideThumb src={post.image} alt={post.title} />

    <h2 className="text-3xl md:text-5xl font-bold font-display text-primary-foreground leading-tight mb-5">
      {post.title}
    </h2>

    <p className="text-primary-foreground text-base md:text-lg max-w-2xl mx-auto mb-7 font-light leading-relaxed line-clamp-3">
      {post.excerpt}
    </p>

    <Button asChild variant="hero" size="lg" className="text-base px-8 py-6 rounded-2xl">
      <Link to={`/blog/${post.slug}`}>
        Read Article <ArrowRight className="w-4 h-4 ml-1" />
      </Link>
    </Button>
  </div>
);

export default HeroSection;
