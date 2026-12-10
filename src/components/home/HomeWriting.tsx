"use client";

import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { FileText } from "lucide-react";

import { apiClient } from "@/lib/api";
import {
  buildPostUrl,
  formatBlogDate,
  type BlogPostSummary,
} from "@/pages/blog/lib/blogContent";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealItemSoft,
} from "@/components/home/motion";

export function HomeWriting() {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const soft = revealItemSoft(reduced);

  const { data: posts } = useQuery({
    queryKey: ["home", "blog", "latest"],
    queryFn: async () => {
      const res = await apiClient.get<{ posts?: BlogPostSummary[] }>(
        "/blog/posts?limit=3",
      );
      return Array.isArray(res.posts) ? res.posts : [];
    },
    staleTime: 10 * 60 * 1000,
  });

  if (!posts || posts.length === 0) return null;

  return (
    <motion.section
      className="w-full border-b border-border bg-background px-6 py-20 text-foreground md:py-24"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto w-full max-w-7xl">
        <motion.div
          variants={item}
          className="mb-10 flex items-end justify-between gap-4"
        >
          <div>
            <p className="storefront-kicker text-primary">
              Writing
            </p>
            <h2 className="mt-3 text-4xl font-medium tracking-tight sm:text-5xl">
              Latest from the desk
            </h2>
          </div>
          <Link
            to="/blog"
            className="hidden text-sm font-medium text-muted-foreground hover:text-foreground sm:inline"
          >
            See all
          </Link>
        </motion.div>

        <div className="grid gap-4 md:grid-cols-3">
          {posts.map((post) => {
            const href = buildPostUrl(post);
            const date = formatBlogDate(post.published_at, {
              month: "short",
              day: "numeric",
              year: "numeric",
            });
            return (
              <motion.div key={post.id} variants={soft}>
                <Link
                  to={href}
                  className="home-rack-tile group flex h-full flex-col overflow-hidden"
                >
                  <div className="aspect-[16/10] overflow-hidden bg-muted">
                    {post.cover_image_url ? (
                      <img
                        src={post.cover_image_url}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover transition-opacity duration-300 group-hover:opacity-90"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center">
                        <FileText className="size-8 text-muted-foreground/30" aria-hidden />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      {post.category_name ?? "Post"}
                      {date ? ` · ${date}` : ""}
                    </p>
                    <h3 className="text-lg leading-snug font-medium tracking-tight group-hover:text-primary">
                      {post.title}
                    </h3>
                  </div>
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </motion.section>
  );
}

export default HomeWriting;
