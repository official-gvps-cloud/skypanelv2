import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion, type Variants } from "framer-motion";
import {
  ArrowRight,
  Clock,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Sparkles,
} from "lucide-react";
import { toast } from "@/lib/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import MarketingPageShell from "@/components/MarketingPageShell";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import { BRAND_NAME } from "@/lib/brand";
import type {
  ContactConfig,
  ContactMethod,
  CustomContactConfig,
  EmailConfig,
  TicketConfig,
  PhoneConfig,
  OfficeConfig,
} from "@/types/contact";
import { apiClient } from "@/lib/api";
import {
  clearSupportChatHandoff,
  readSupportChatHandoff,
} from "@/hooks/useSupportChat";

/* ─── Animation Variants ─────────────────────────────────────────── */

const revealContainer: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

const revealItem: Variants = {
  hidden: { opacity: 0, y: 22 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
};

/* ─── Default Fallback Data ───────────────────────────────────────── */

const DEFAULT_CATEGORIES = [
  {
    id: "1",
    label: "General inquiry",
    value: "general",
    display_order: 0,
    is_active: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "2",
    label: "Pricing & sales",
    value: "sales",
    display_order: 1,
    is_active: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "3",
    label: "Technical support",
    value: "support",
    display_order: 2,
    is_active: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "4",
    label: "Billing",
    value: "billing",
    display_order: 3,
    is_active: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "5",
    label: "Partnership",
    value: "partnership",
    display_order: 4,
    is_active: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "6",
    label: "Other",
    value: "other",
    display_order: 5,
    is_active: true,
    created_at: "",
    updated_at: "",
  },
];

const DEFAULT_AVAILABILITY = [
  {
    id: "1",
    day_of_week: "Weekdays",
    is_open: true,
    hours_text: "9:00 AM – 6:00 PM EST",
    display_order: 0,
    created_at: "",
    updated_at: "",
  },
  {
    id: "2",
    day_of_week: "Saturday",
    is_open: true,
    hours_text: "10:00 AM – 4:00 PM EST",
    display_order: 1,
    created_at: "",
    updated_at: "",
  },
  {
    id: "3",
    day_of_week: "Sunday",
    is_open: false,
    hours_text: "Closed",
    display_order: 2,
    created_at: "",
    updated_at: "",
  },
];

const DEFAULT_EMERGENCY_TEXT =
  "Available 24/7 for customers with enterprise SLAs. Call the hotline in your runbook for immediate response.";

function customMethodHref(method: ContactMethod): string {
  const cfg = (method.config || {}) as CustomContactConfig;
  if (typeof cfg.url === "string" && cfg.url.trim()) return cfg.url.trim();
  if (typeof cfg.chat_url === "string" && cfg.chat_url.trim()) return cfg.chat_url.trim();
  return "";
}

function customMethodCta(method: ContactMethod): string {
  const cfg = (method.config || {}) as CustomContactConfig;
  if (typeof cfg.button_label === "string" && cfg.button_label.trim()) {
    return cfg.button_label.trim();
  }
  return "Open";
}

function ContactMethodCard({ method }: { method: ContactMethod }) {
  if (method.method_type === "email") {
    const config = method.config as EmailConfig;
    return (
      <Card className="home-feature-card border-primary/25">
        <CardContent className="space-y-4 p-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted">
            <Mail className="h-7 w-7 text-primary" />
          </div>
          <h3 className="text-xl font-semibold">{method.title || "Email"}</h3>
          {method.description && (
            <p className="text-sm text-muted-foreground">{method.description}</p>
          )}
          <div className="space-y-2">
            <a
              href={`mailto:${config?.email_address || "support@skypanel.io"}`}
              className="text-sm font-medium text-primary hover:underline"
            >
              {config?.email_address || "support@skypanel.io"}
            </a>
            <p className="text-xs text-muted-foreground">
              {config?.response_time || "Response within 24 hours"}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (method.method_type === "ticket") {
    const config = method.config as TicketConfig;
    return (
      <Card className="home-feature-card border-primary/25">
        <CardContent className="space-y-4 p-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted">
            <MessageSquare className="h-7 w-7 text-primary" />
          </div>
          <h3 className="text-xl font-semibold">{method.title || "Support Ticket"}</h3>
          {method.description && (
            <p className="text-sm text-muted-foreground">{method.description}</p>
          )}
          {config?.priority_queues && config.priority_queues.length > 0 && (
            <>
              <Separator className="my-2" />
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Priority queues
              </p>
              <ul className="space-y-2">
                {config.priority_queues.map((queue, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    <span className="text-muted-foreground">
                      {queue.label} ({queue.response_time})
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {config?.dashboard_link && (
            <Button variant="ghost" asChild className="px-0">
              <Link to={config.dashboard_link}>Open dashboard →</Link>
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  if (method.method_type === "phone") {
    const config = method.config as PhoneConfig;
    return (
      <Card className="home-feature-card border-primary/25">
        <CardContent className="space-y-4 p-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted">
            <Phone className="h-7 w-7 text-primary" />
          </div>
          <h3 className="text-xl font-semibold">{method.title || "Phone"}</h3>
          {method.description && (
            <p className="text-sm text-muted-foreground">{method.description}</p>
          )}
          <div className="space-y-2">
            <a
              href={`tel:${config?.phone_number || "+1-800-000-0000"}`}
              className="text-sm font-medium text-primary hover:underline"
            >
              {config?.phone_number || "+1-800-000-0000"}
            </a>
            <p className="text-xs text-muted-foreground">
              {config?.availability_text || "Available during business hours"}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (method.method_type === "office") {
    const config = method.config as OfficeConfig;
    return (
      <Card className="home-feature-card border-primary/25">
        <CardContent className="space-y-4 p-6">
          <div className="flex h-14 w-14 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted">
            <MapPin className="h-7 w-7 text-primary" />
          </div>
          <h3 className="text-xl font-semibold">{method.title || "Office"}</h3>
          {method.description && (
            <p className="text-sm text-muted-foreground">{method.description}</p>
          )}
          <div className="flex items-start gap-3 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary/70" />
            <div>
              {config?.address_line1 || "123 Cloud Street"}
              <br />
              {config?.address_line2 && (
                <>
                  {config.address_line2}
                  <br />
                </>
              )}
              {config?.city || "San Francisco"}, {config?.state || "CA"}{" "}
              {config?.postal_code || "94105"}
              <br />
              {config?.country || "United States"}
            </div>
          </div>
          {config?.appointment_required && (
            <p className="text-xs text-muted-foreground">{config.appointment_required}</p>
          )}
        </CardContent>
      </Card>
    );
  }

  const href = customMethodHref(method);
  const cta = customMethodCta(method);
  const isInternal = href.startsWith("/");
  const isHttp = /^https?:\/\//i.test(href);

  return (
    <Card className="home-feature-card border-primary/25">
      <CardContent className="space-y-4 p-6">
        <div className="flex h-14 w-14 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted">
          <MessageCircle className="h-7 w-7 text-primary" />
        </div>
        <h3 className="text-xl font-semibold">{method.title}</h3>
        {method.description && (
          <p className="text-sm text-muted-foreground">{method.description}</p>
        )}
        {href ? (
          <Button variant="ghost" asChild className="px-0">
            {isInternal ? (
              <Link to={href}>{cta} →</Link>
            ) : (
              <a
                href={href}
                target={isHttp ? "_blank" : undefined}
                rel={isHttp ? "noopener noreferrer" : undefined}
              >
                {cta} →
              </a>
            )}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

/* ─── Component ──────────────────────────────────────────────────── */

export default function Contact() {
  const [searchParams] = useSearchParams();
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    subject: "",
    category: "",
    message: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [contactConfig, setContactConfig] = useState<ContactConfig | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  // Prefill from AI support chat handoff (sessionStorage) and/or query params
  useEffect(() => {
    const fromQuery = {
      name: searchParams.get("name") || "",
      email: searchParams.get("email") || "",
      subject: searchParams.get("subject") || "",
      category: searchParams.get("category") || "",
      message: searchParams.get("message") || "",
    };
    const wantsHandoff =
      searchParams.get("handoff") === "1" ||
      searchParams.get("from") === "support-chat";
    const handoff = wantsHandoff ? readSupportChatHandoff() : null;

    if (handoff || fromQuery.subject || fromQuery.message || fromQuery.email || fromQuery.name) {
      setFormData((prev) => ({
        name: fromQuery.name || handoff?.name || prev.name,
        email: fromQuery.email || handoff?.email || prev.email,
        subject: fromQuery.subject || handoff?.subject || prev.subject,
        category: fromQuery.category || handoff?.category || prev.category,
        message: fromQuery.message || handoff?.message || prev.message,
      }));
      if (handoff) {
        clearSupportChatHandoff();
      }
    }
  }, [searchParams]);

  // Fetch contact configuration on mount
  useEffect(() => {
    const fetchContactConfig = async () => {
      try {
        setIsLoading(true);
        const data = await apiClient.get<ContactConfig>("/contact/config");
        setContactConfig(data);
      } catch (err) {
        console.error("Error fetching contact config:", err);
        // Use default fallback data
        setContactConfig({
          categories: DEFAULT_CATEGORIES,
          methods: {},
          availability: DEFAULT_AVAILABILITY,
          emergency_support_text: DEFAULT_EMERGENCY_TEXT,
        });
      } finally {
        setIsLoading(false);
      }
    };

    fetchContactConfig();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const work = apiClient
        .post<{ ticketId?: string; message?: string; error?: string; errors?: Array<{ msg?: string }> }>(
          "/contact",
          {
            name: formData.name,
            email: formData.email,
            subject: formData.subject,
            category: formData.category,
            message: formData.message,
          },
        )
        .then((data) => {
          if (data.error || Array.isArray(data.errors)) {
            let errorMessage = data.error || "Failed to send message.";
            if (Array.isArray(data.errors) && data.errors.length > 0) {
              errorMessage = data.errors
                .map((err: { msg?: string }) => err?.msg || "Validation error")
                .join(", ");
            }
            throw new Error(errorMessage);
          }
          return data;
        });

      toast.promise(work, {
        loading: "Sending message…",
        success: "Message sent — we'll get back to you soon.",
        error: (err: any) => err?.message || "Failed to send message",
      });
      await work;

      setFormData({
        name: "",
        email: "",
        subject: "",
        category: "",
        message: "",
      });
    } catch (err: any) {
      // toast.promise already surfaced the error
      console.error("Failed to send contact message:", err);
    }
    setIsSubmitting(false);
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    setFormData((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  };

  // Get active categories sorted by display_order
  const categories =
    contactConfig?.categories
      .filter((cat) => cat.is_active)
      .sort((a, b) => a.display_order - b.display_order) ||
    DEFAULT_CATEGORIES;

  // Get active contact methods in admin display order
  const orderedContactMethods = (
    contactConfig
      ? Object.values(contactConfig.methods).filter((m): m is ContactMethod => Boolean(m))
      : []
  ).sort(
    (a, b) =>
      (a.display_order ?? 0) - (b.display_order ?? 0) ||
      String(a.method_type).localeCompare(String(b.method_type)),
  );

  // Get availability schedule
  const availability =
    contactConfig?.availability.sort(
      (a, b) => a.display_order - b.display_order,
    ) || DEFAULT_AVAILABILITY;
  const emergencyText =
    contactConfig?.emergency_support_text || DEFAULT_EMERGENCY_TEXT;

  // Show loading state
  if (isLoading) {
    return (
      <MarketingPageShell background="aurora">
        <div className="flex min-h-[60vh] items-center justify-center px-4">
          <div className="space-y-4 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
            <p className="text-muted-foreground">Loading contact information...</p>
          </div>
        </div>
      </MarketingPageShell>
    );
  }

  return (
    <MarketingPageShell background="aurora">
        <section className="relative overflow-hidden border-b border-border/40 pt-[var(--topbar-height,5rem)]">
          <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
            </div>
          <div className="home-orb home-orb--1" aria-hidden="true" />
          <div className="home-orb home-orb--2" aria-hidden="true" />
          <div className="home-orb home-orb--3" aria-hidden="true" />
          <div className="home-grid-mask absolute inset-0 z-[1]" aria-hidden="true" />

          <div className="relative z-[2] mx-auto max-w-7xl px-4 pb-20 pt-24 sm:px-6 lg:px-8 lg:pb-24 lg:pt-28">
            <motion.div
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65 }}
              className="space-y-8"
            >
              <MarketingHero
                eyebrow={
                  <Badge
                    variant="outline"
                    className="w-fit rounded-[0.5rem] border-primary/30 bg-primary/5 px-4 py-1.5 text-primary"
                  >
                    <Sparkles className="mr-2 h-3.5 w-3.5" />
                    Contact {BRAND_NAME}
                  </Badge>
                }
                title={`Talk with the ${BRAND_NAME} team`}
                subtitle="Whether you're evaluating our platform, planning a migration, or need help with an existing deployment, we respond fast—and with real engineers."
                actions={
                  <>
                    <Button size="lg" className="h-12 px-7 home-btn-glow group" asChild>
                      <Link to="/support">
                        Open a ticket
                        <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </Link>
                    </Button>
                    <Button size="lg" variant="outline" className="h-12 px-7" asChild>
                      <Link to="/contact">Talk to sales</Link>
                    </Button>
                  </>
                }
              />

              <div className="flex flex-wrap items-center gap-6 pt-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary/70" />
                  1 hr avg. response for priority tickets
                </span>
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary/70" />
                  Dedicated success engineers
                </span>
              </div>
            </motion.div>
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-8 lg:grid-cols-[1fr_1.6fr]">
              {/* Left column — Contact method cards */}
              <motion.div
                variants={revealContainer}
                initial="hidden"
                whileInView="show"
                viewport={{ once: true }}
                className="space-y-5"
              >
                {orderedContactMethods.map((method) => (
                  <motion.div key={method.id || method.method_type} variants={revealItem}>
                    <ContactMethodCard method={method} />
                  </motion.div>
                ))}

                {/* Self-serve resources card */}
                <motion.div variants={revealItem}>
                  <Card className="home-gradient-border-top home-glass-panel border-primary/25">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg">
                        Self-serve resources
                      </CardTitle>
                      <CardDescription>
                        Instant answers for common requests
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <Button
                        variant="ghost"
                        asChild
                        className="h-auto w-full justify-start px-0 py-2 text-left"
                      >
                        <Link to="/faq" className="font-medium text-primary">
                          Browse FAQs →
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        asChild
                        className="h-auto w-full justify-start px-0 py-2 text-left"
                      >
                        <Link
                          to="/status"
                          className="font-medium text-primary"
                        >
                          Check platform status →
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        asChild
                        className="h-auto w-full justify-start px-0 py-2 text-left"
                      >
                        <Link
                          to="/docs"
                          className="font-medium text-primary"
                        >
                          Browse documentation →
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                </motion.div>
              </motion.div>

              {/* Right column — Contact form + availability */}
              <motion.div
                variants={revealContainer}
                initial="hidden"
                whileInView="show"
                viewport={{ once: true }}
                className="space-y-6"
              >
                {/* Contact form */}
                <motion.div variants={revealItem}>
                  <Card className="home-glass-panel border-border">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-2xl">Send us a message</CardTitle>
                      <CardDescription>
                        Tell us what you need and we&apos;ll route it to the right
                        specialist.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-4">
                      <form onSubmit={handleSubmit} className="space-y-6">
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="name">Name *</Label>
                            <Input
                              id="name"
                              name="name"
                              value={formData.name}
                              onChange={handleChange}
                              placeholder="John Doe"
                              autoComplete="name"
                              required
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="email">Email *</Label>
                            <Input
                              id="email"
                              name="email"
                              type="email"
                              value={formData.email}
                              onChange={handleChange}
                              placeholder="john@example.com"
                              autoComplete="email"
                              required
                            />
                          </div>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="category">Category *</Label>
                            <Select
                              value={formData.category}
                              onValueChange={(value) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  category: value,
                                }))
                              }
                              required
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Select a category" />
                              </SelectTrigger>
                              <SelectContent>
                                {categories.map((category) => (
                                  <SelectItem
                                    key={category.id}
                                    value={category.value}
                                  >
                                    {category.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="subject">Subject *</Label>
                            <Input
                              id="subject"
                              name="subject"
                              value={formData.subject}
                              onChange={handleChange}
                              placeholder="Brief summary of your request"
                              required
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="message">Message *</Label>
                          <Textarea
                            id="message"
                            name="message"
                            value={formData.message}
                            onChange={handleChange}
                            placeholder="Include relevant context—services affected, urgency, or links to dashboards."
                            rows={6}
                            required
                          />
                        </div>

                        <Button
                          type="submit"
                          size="lg"
                          className="w-full home-btn-glow"
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? (
                            <>Sending…</>
                          ) : (
                            <>
                              Send message
                              <ArrowRight className="ml-2 h-4 w-4" />
                            </>
                          )}
                        </Button>
                      </form>
                    </CardContent>
                  </Card>
                </motion.div>

                {/* Availability card */}
                <motion.div variants={revealItem}>
                  <Card className="home-glass-panel border-primary/25">
                    <CardHeader>
                      <CardTitle>Availability</CardTitle>
                      <CardDescription>
                        Standard response windows for each channel
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {availability.map((schedule) => (
                        <div
                          key={schedule.id}
                          className="flex items-center justify-between rounded-[0.5rem] border border-border/60 bg-background px-4 py-2.5"
                        >
                          <span className="text-sm text-muted-foreground">
                            {schedule.day_of_week}
                          </span>
                          <span className="text-sm font-medium">
                            {schedule.is_open ? schedule.hours_text : "Closed"}
                          </span>
                        </div>
                      ))}
                      {emergencyText && (
                        <>
                          <Separator className="my-4" />
                          <div className="rounded-[0.5rem] border border-primary/20 bg-primary/5 px-4 py-3">
                            <p className="text-xs text-muted-foreground">
                              <span className="font-semibold text-primary">
                                Emergency support:{" "}
                              </span>
                              {emergencyText}
                            </p>
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </motion.div>
              </motion.div>
            </div>
          </div>
</section>
    </MarketingPageShell>
  );
}
