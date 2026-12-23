import { api } from "../api";
import type { SearchResults } from "@/service/search";

const searchApi = api.injectEndpoints({
  endpoints: (builder) => ({
    /** 全站搜尋（⌘K）：學生、課程、卡號。 */
    searchClassroom: builder.query<SearchResults, string>({
      query: (q) => `search?q=${encodeURIComponent(q)}`,
      providesTags: ["Student", "Lesson", "StudentCard"],
    }),
  }),
});

export const { useSearchClassroomQuery } = searchApi;
