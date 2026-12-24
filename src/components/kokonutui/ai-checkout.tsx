/**
 * @author: @kokonutui
 * @description: AI Checkout
 * @version: 1.1.0
 * @date: 2026-10-31
 * @license: MIT
 * Changed for this app: only the order card, showing a bill worked out by our own rules. The stepper counts nights.
 * No sample order, chat text, saved card, pay button or receipt, because this app takes no payments. No dark mode.
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 */

import { Minus, Plus } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useState } from "react";

interface CheckoutProps {
  title: string;
  subtitle: string;
  photo?: string;
  nights: number;
  /** False when the unit is not free for one more night. */
  canAdd: boolean;
  onNights: (nights: number) => void;
  lines: { label: string; value: string }[];
  total: string;
  /** Shown under the total, such as the advance and what is left. */
  after: { label: string; value: string }[];
  note: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const ROLL = {
  enter: (dir: number) => ({ y: `${60 * dir}%`, opacity: 0, filter: "blur(2px)" }),
  exit: (dir: number) => ({ y: `${-60 * dir}%`, opacity: 0, filter: "blur(2px)" }),
};

export default function AICheckout({
  title,
  subtitle,
  photo,
  nights,
  canAdd,
  onNights,
  lines,
  total,
  after,
  note,
}: CheckoutProps) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="rounded-xl border border-stone-200 bg-white">
        <div className="flex items-center gap-3 p-3">
          {photo && <img alt="" className="size-12 shrink-0 rounded-lg object-cover" src={photo} />}
          <div className="min-w-0">
            <p className="font-semibold text-stone-900">{title}</p>
            <p className="text-sm text-stone-600">{subtitle}</p>
          </div>
        </div>
        <div className="mx-3 flex items-center justify-between border-stone-300 border-t border-dashed py-2">
          <span>Nights</span>
          <Stepper canAdd={canAdd} onChange={onNights} value={nights} />
        </div>
        <dl className="mx-3 border-stone-300 border-t border-dashed py-2">
          {lines.map((line) => (
            <Line key={line.label} {...line} />
          ))}
        </dl>
        <dl className="border-stone-200 border-t px-3 py-2">
          <div className="flex items-baseline justify-between gap-3 font-semibold text-stone-900">
            <dt>Total</dt>
            <dd className="text-xl">
              <Rolling value={total} />
            </dd>
          </div>
          {after.map((line) => (
            <Line key={line.label} {...line} />
          ))}
        </dl>
      </div>
      <p className="mt-2 text-sm text-stone-600">{note}</p>
    </MotionConfig>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <dt>{label}</dt>
      <dd className="text-stone-900">
        <Rolling value={value} />
      </dd>
    </div>
  );
}

/** Text that rolls when it changes: up when the number grows, down when it shrinks. */
function Rolling({ value }: { value: string }) {
  const amount = Number(value.replace(/[^0-9.]/g, ""));
  const [last, setLast] = useState({ amount, dir: 1 });
  if (last.amount !== amount) {
    setLast({ amount, dir: amount < last.amount ? -1 : 1 });
  }
  return (
    <span className="relative inline-flex overflow-hidden tabular-nums">
      <AnimatePresence custom={last.dir} initial={false} mode="popLayout">
        <motion.span
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          custom={last.dir}
          exit="exit"
          initial="enter"
          key={value}
          transition={{ duration: 0.22, ease: EASE_OUT }}
          variants={ROLL}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Stepper({ value, canAdd, onChange }: { value: number; canAdd: boolean; onChange: (n: number) => void }) {
  const button =
    "flex size-11 items-center justify-center rounded-full text-primary transition-colors duration-100 hover:bg-primary-50 disabled:pointer-events-none disabled:opacity-30";
  return (
    <div className="flex items-center rounded-full border border-stone-300">
      <button aria-label="One night fewer" className={button} disabled={value <= 1} onClick={() => onChange(value - 1)} type="button">
        <Minus aria-hidden className="size-4" />
      </button>
      <span aria-live="polite" className="min-w-6 text-center font-semibold text-stone-900">
        <Rolling value={String(value)} />
      </span>
      <button aria-label="One night more" className={button} disabled={!canAdd} onClick={() => onChange(value + 1)} type="button">
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}
