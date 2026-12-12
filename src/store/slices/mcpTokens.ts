import { api } from "../api";

/** One AI 助手 link (the secret itself only comes back from create). */
export type McpTokenSummary = {
  id: number;
  name: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};

const mcpTokensApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getMcpTokens: builder.query<McpTokenSummary[], void>({
      query: () => "mcp-tokens",
      transformResponse: (body: { tokens: McpTokenSummary[] }) => body.tokens,
      providesTags: ["McpToken"],
    }),
    createMcpToken: builder.mutation<McpTokenSummary & { token: string }, { name: string }>({
      query: (body) => ({ url: "mcp-tokens", method: "POST", body }),
      invalidatesTags: ["McpToken"],
    }),
    revokeMcpToken: builder.mutation<void, number>({
      query: (id) => ({ url: `mcp-tokens/${id}`, method: "DELETE" }),
      invalidatesTags: ["McpToken"],
    }),
  }),
});

export const { useGetMcpTokensQuery, useCreateMcpTokenMutation, useRevokeMcpTokenMutation } = mcpTokensApi;
