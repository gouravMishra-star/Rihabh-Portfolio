// Client-side contact form submission via EmailJS.
//
// The site is statically exported (no server), so the email is sent straight
// from the browser using the EmailJS *public* key. The private key must never
// be shipped to the client, so it is not used here.
//
// Required env vars (set in .env.local before `next build`):
//   NEXT_PUBLIC_EMAILJS_SERVICE_ID
//   NEXT_PUBLIC_EMAILJS_TEMPLATE_ID
//   NEXT_PUBLIC_EMAILJS_PUBLIC_KEY

const EMAILJS_API_URL = "https://api.emailjs.com/api/v1.0/email/send";

const PROJECT_TYPE_LABELS: Record<string, string> = {
  "motion-design": "Motion Design",
  "ai-video-production": "AI Video Production",
  educational: "Educational",
  "saas-explainer": "SaaS Explainer",
  "product-ads": "Product Ads",
  "3d-look-development": "3D Look Development",
  other: "Other",
};

const BLOCKED_EMAIL_DOMAINS = [
  "tempmail",
  "mailinator",
  "10minutemail",
  "guerrillamail",
];

export type ContactPayload = {
  name: string;
  email: string;
  message: string;
  projectType: string;
  timeline: string;
  honeypot: string;
};

export type ContactResult = { ok: true } | { ok: false; error: string };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateContact(
  payload: ContactPayload
): { ok: true } | { ok: false; error: string } {
  // Honeypot: bots fill the hidden field, humans don't.
  if (payload.honeypot) {
    return { ok: false, error: "Spam detected" };
  }

  if (!payload.name || !payload.email || !payload.message) {
    return { ok: false, error: "Missing required fields" };
  }

  if (
    payload.name.length > 100 ||
    payload.email.length > 250 ||
    payload.message.length > 5000 ||
    payload.projectType.length > 100 ||
    payload.timeline.length > 100
  ) {
    return { ok: false, error: "Input text exceeds maximum allowed limit" };
  }

  if (!EMAIL_REGEX.test(payload.email)) {
    return { ok: false, error: "Invalid email format" };
  }

  if (payload.message.length < 30) {
    return {
      ok: false,
      error: "Message should be at least 30 characters long",
    };
  }

  const domain = payload.email.split("@")[1]?.toLowerCase();
  if (domain && BLOCKED_EMAIL_DOMAINS.some((b) => domain.includes(b))) {
    return { ok: false, error: "Temporary email addresses are not allowed" };
  }

  return { ok: true };
}

export async function sendContactEmail(
  input: ContactPayload
): Promise<ContactResult> {
  const payload: ContactPayload = {
    name: input.name.trim(),
    email: input.email.trim(),
    message: input.message.trim(),
    projectType: input.projectType.trim(),
    timeline: input.timeline.trim(),
    honeypot: input.honeypot.trim(),
  };

  const validation = validateContact(payload);
  if (!validation.ok) return validation;

  const serviceId = process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID;
  const templateId = process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID;
  const publicKey = process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY;

  if (!serviceId || !templateId || !publicKey) {
    return { ok: false, error: "Contact form is not configured yet." };
  }

  const formattedProjectType = payload.projectType
    ? PROJECT_TYPE_LABELS[payload.projectType] || payload.projectType
    : "Not specified";

  const formattedTime = `${new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date())} IST`;

  try {
    const response = await fetch(EMAILJS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        template_params: {
          name: payload.name,
          email: payload.email,
          project_type: formattedProjectType,
          timeline: payload.timeline || "Not specified",
          message: payload.message,
          time: formattedTime,
        },
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      return {
        ok: false,
        error: text || "Failed to send message. Please try again.",
      };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: "Network error. Please try again." };
  }
}
