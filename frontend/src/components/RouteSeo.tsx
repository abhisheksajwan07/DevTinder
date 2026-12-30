import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE_URL = "https://devtinder.abhishekbytes.space";
const DEFAULT_TITLE = "DevTinder — Match With Developers Who Build Like You";
const DEFAULT_DESCRIPTION =
  "Match with developers who build like you using Voyage AI vector embeddings, pgvector semantic matching, featured GitHub repos, and real-time pair chat.";

type RouteMeta = {
  title: string;
  description?: string;
  robots: string;
  canonical?: string;
};

function getRouteMeta(pathname: string): RouteMeta {
  if (pathname === "/") {
    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      robots: "index, follow, max-image-preview:large",
      canonical: `${SITE_URL}/`,
    };
  }

  if (pathname === "/signup") {
    return {
      title: "Create Account | DevTinder",
      description:
        "Create a free DevTinder account with GitHub, Google, or email to match with developers who share your tech stack.",
      robots: "index, follow",
      canonical: `${SITE_URL}/signup`,
    };
  }

  if (pathname === "/signin") {
    return {
      title: "Sign In | DevTinder",
      description:
        "Sign in to DevTinder to discover compatible developers, manage matches, and chat in real time.",
      robots: "index, follow",
      canonical: `${SITE_URL}/signin`,
    };
  }

  if (pathname === "/forgot-password") {
    return {
      title: "Forgot Password | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/reset-password") {
    return {
      title: "Reset Password | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/verify-email") {
    return {
      title: "Verify Email | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/onboarding") {
    return {
      title: "Onboarding | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/app" || pathname === "/app/discover") {
    return {
      title: "Discover Developers | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/app/matches") {
    return {
      title: "Matches | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname.startsWith("/app/chat")) {
    return {
      title: "Chat | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/app/sessions") {
    return {
      title: "Active Sessions | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname.startsWith("/app/profile")) {
    return {
      title: "Profile | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  if (pathname === "/app/settings") {
    return {
      title: "Settings | DevTinder",
      robots: "noindex, nofollow",
    };
  }

  // Fallback routes render LandingPage on unknown paths; prevent indexing duplicates
  return {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    robots: "noindex, nofollow",
  };
}

function setMetaTag(attr: "name" | "property", key: string, content: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`,
  );
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

function setCanonical(href: string | undefined) {
  const existing = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]',
  );
  if (!href) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.setAttribute("href", href);
    return;
  }
  const link = document.createElement("link");
  link.setAttribute("rel", "canonical");
  link.setAttribute("href", href);
  document.head.appendChild(link);
}

export default function RouteSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    const meta = getRouteMeta(pathname);
    const description = meta.description ?? DEFAULT_DESCRIPTION;

    document.title = meta.title;
    setMetaTag("name", "description", description);
    setMetaTag("name", "robots", meta.robots);
    setMetaTag("property", "og:title", meta.title);
    setMetaTag("property", "og:description", description);
    setMetaTag("name", "twitter:title", meta.title);
    setMetaTag("name", "twitter:description", description);
    if (meta.canonical) {
      setCanonical(meta.canonical);
      setMetaTag("property", "og:url", meta.canonical);
    } else {
      setCanonical(undefined);
    }
  }, [pathname]);

  return null;
}
