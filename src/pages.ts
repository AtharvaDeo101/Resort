import { useRef, useState } from 'react'

export const PAGE_SIZE = 10

/** A long list, ten at a time. `filters` is the search and filters as text: when they change it goes back to `start`, a page from 0. */
export function usePages<T>(list: T[], filters: string, start = 0) {
  const [chosen, setChosen] = useState({ filters, page: start })
  const top = useRef<HTMLDivElement>(null)
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const page = Math.min(Math.max(chosen.filters === filters ? chosen.page : start, 0), pages - 1)
  const first = page * PAGE_SIZE
  const onPage = list.slice(first, first + PAGE_SIZE)
  return {
    onPage,
    /** Goes on the box around the list, which is scrolled to when the page changes. */
    top,
    /** Such as "1 to 10 of 13", or "3 of 13" when they fit on one page. */
    showing: (total: number) => (pages > 1 ? `${first + 1} to ${first + onPage.length} of ${list.length}` : `${list.length} of ${total}`),
    buttons: {
      page,
      pages,
      turn: (to: number) => {
        setChosen({ filters, page: to })
        top.current?.scrollIntoView()
      },
    },
  }
}
