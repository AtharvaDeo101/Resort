// A discount as a percentage or an amount. Both are for the whole stay, never for each night.

import { useId } from 'react'
import { type Discount, money, parsePercent, parseRupees, percentOf } from './rules.ts'
import type { Paise, Percent } from './types.ts'
import { Input, MoneyInput } from './ui.tsx'

/** `price` is for the rooms and all nights, before discount. Without it, only the limit is shown. */
export function DiscountInput({ value, onChange, price, limit }: { value: Discount; onChange: (value: Discount) => void; price?: Paise; limit: Percent }) {
  const { discountIn, discount } = value
  const id = useId()
  const amount = discountIn === 'Amount'
  const typed = discount.trim() !== ''
  const percent = parsePercent(discount)
  // What is typed cannot be read yet, such as '.5' or '1500' as a percentage
  const unread = typed && (amount ? parseRupees(discount) : percent) === null
  const off = !typed || price === undefined || unread ? null : amount ? parseRupees(discount) : percentOf(price, percent!)
  const over = unread || (price !== undefined && off !== null && off * 100 > price * limit)
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm">Discount on the whole stay</legend>
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex rounded-lg border border-stone-300 bg-stone-100 p-0.5">
          {(['Amount', 'Percentage'] as const).map((kind) => (
            <label key={kind} className="flex min-h-10 cursor-pointer items-center rounded-md px-3 text-sm font-medium text-stone-700 has-checked:bg-primary has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary">
              <input
                type="radio"
                name={id}
                className="sr-only"
                checked={discountIn === kind}
                // 1000 as an amount is no use as a percentage
                onChange={() => onChange({ discountIn: kind, discount: '' })}
              />
              {kind === 'Amount' ? '₹ Amount' : '% Percentage'}
            </label>
          ))}
        </div>
        <div className="w-full sm:w-52">
          {amount ? (
            <MoneyInput aria-label="Discount amount (₹)" aria-describedby={`${id}-note`} value={discount} onChange={(next) => onChange({ discountIn, discount: next })} />
          ) : (
            <Input
              aria-label="Discount percentage" aria-describedby={`${id}-note`} inputMode="decimal" placeholder="Such as 10" value={discount}
              onChange={(e) => onChange({ discountIn, discount: e.target.value.replace(/[^\d.]/g, '') })}
            />
          )}
        </div>
      </div>
      <p id={`${id}-note`} className={`mt-1 text-sm ${over ? 'font-medium text-red-700' : 'text-stone-600'}`}>
        {unread && (amount ? 'Enter the discount in rupees. ' : 'Enter the discount as a number from 0 to 100. ')}
        {off !== null && !over && `${money(off)} comes off the room price once, not each night. `}
        {price === undefined ? `Up to ${limit}%.` : `Up to ${limit}%, which is ${money(Math.floor((price * limit) / 100))}.`}
      </p>
    </fieldset>
  )
}
