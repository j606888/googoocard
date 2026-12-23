"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpenText, CreditCard, Search, Users, type LucideIcon } from "lucide-react";
import { useSearchClassroomQuery } from "@/store/slices/search";

const OPEN_EVENT = "googoocard:open-search";

/** 從任何地方打開全站搜尋（側欄的搜尋列、手機頁首的放大鏡）。 */
export const openGlobalSearch = () => window.dispatchEvent(new Event(OPEN_EVENT));

interface Item {
  key: string;
  href: string;
  title: string;
  sub: string;
  Icon: LucideIcon;
}

const useDebounced = (value: string, ms: number) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
};

/**
 * 全站搜尋：⌘K／Ctrl+K 或 `openGlobalSearch()` 打開，找學生名字、課名、卡號，選了直接跳過去。
 * 整個老師端只掛一個（`app/(main)/layout.tsx`）。面板貼著上緣：手機鍵盤彈出來也不會蓋住結果。
 */
const GlobalSearch = () => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const query = useDebounced(text.trim(), 150);
  const { currentData, isFetching } = useSearchClassroomQuery(query, { skip: !open || !query });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((value) => !value);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  const items = useMemo<Item[]>(() => {
    if (!query || !currentData) return [];
    return [
      ...currentData.cards.map((c) => ({
        key: `card-${c.id}`,
        href: `/students/${c.studentId}`,
        title: `${c.serial} ${c.cardName}`,
        sub: `${c.studentName} · 剩 ${c.remainingSessions} 堂`,
        Icon: CreditCard,
      })),
      ...currentData.students.map((s) => ({
        key: `student-${s.id}`,
        href: `/students/${s.id}`,
        title: s.name,
        sub: s.archived ? "學生 · 已封存" : "學生",
        Icon: Users,
      })),
      ...currentData.lessons.map((l) => ({
        key: `lesson-${l.id}`,
        href: `/lessons/${l.id}`,
        title: l.name,
        sub: ["課程", l.locationName, l.finished && "已結束"].filter(Boolean).join(" · "),
        Icon: BookOpenText,
      })),
    ];
  }, [query, currentData]);

  // 結果換了就回到第一筆。
  useEffect(() => setActive(0), [items]);

  const close = () => {
    setOpen(false);
    setText("");
  };
  const go = (item: Item) => {
    close();
    router.push(item.href);
  };

  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length === 0) return;
      const next = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      setActive(next);
      listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing && items[active]) {
      e.preventDefault();
      go(items[active]);
    }
  };

  const waiting = !!query && (isFetching || text.trim() !== query) && items.length === 0;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <Dialog.Portal>
        <Dialog.Overlay className="rd-overlay fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-3 left-1/2 z-50 flex max-h-[min(70vh,560px)] w-[calc(100%-1.5rem)] max-w-[560px] -translate-x-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-xl outline-none lg:top-[12vh]"
        >
          <Dialog.Title className="sr-only">搜尋</Dialog.Title>
          <div className="flex h-14 shrink-0 items-center gap-3 px-4">
            <Search aria-hidden="true" className="size-5 shrink-0 text-ink-3" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onInputKey}
              placeholder="搜尋學生、課程、卡號"
              aria-label="搜尋學生、課程、卡號"
              role="combobox"
              aria-expanded={items.length > 0}
              aria-controls="global-search-results"
              aria-activedescendant={items[active] ? `gs-${items[active].key}` : undefined}
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-3"
            />
            <button
              type="button"
              onClick={close}
              className="shrink-0 cursor-pointer rounded-lg px-2 py-1.5 text-sm text-ink-3 hover:bg-band lg:hidden"
            >
              取消
            </button>
          </div>
          {query && (
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-line p-1.5">
              {items.length > 0 ? (
                <ul ref={listRef} id="global-search-results" role="listbox" aria-label="搜尋結果">
                  {items.map((item, index) => (
                    <li
                      key={item.key}
                      id={`gs-${item.key}`}
                      role="option"
                      aria-selected={index === active}
                      onClick={() => go(item)}
                      onMouseMove={() => setActive(index)}
                      className={`flex min-h-13 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ${
                        index === active ? "bg-primary-50" : ""
                      }`}
                    >
                      <item.Icon aria-hidden="true" className="size-5 shrink-0 text-ink-3" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-ink">{item.title}</span>
                        <span className="block truncate text-[13px] text-ink-3">{item.sub}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-6 text-center text-sm text-ink-3">
                  {waiting ? "搜尋中…" : `找不到「${query}」`}
                </p>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default GlobalSearch;
