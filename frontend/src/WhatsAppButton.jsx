import { WHATSAPP_NUMBER } from "./config.js";

export const waReady = /^[6-9]\d{9}$/.test(WHATSAPP_NUMBER);
export const waLink = (text) => `https://wa.me/91${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;

export function WhatsAppFloat({ user }) {
  if (!waReady) return null;
  const text = `Hello Paisa Business, I am ${user.name} (${user.email}). I need help with my loan.`;
  return (
    <a className="wa-float" href={waLink(text)} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.2-5.4A8.4 8.4 0 1 1 21 11.5z" />
        <path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-2-1-.9.7a3.5 3.5 0 0 1-1.6-1.6l.7-.9-1-2z" />
      </svg>
      <span>Chat on WhatsApp</span>
    </a>
  );
}