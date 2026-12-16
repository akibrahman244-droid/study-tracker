import NextAuth from "next-auth";
import GoogleProvider from "next-auth/providers/google";

export const authOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],
  callbacks: {
    // Keep the Google ID token so the app can sign into Firebase silently (planner sync, no extra click).
    async jwt({ token, account }) {
      if (account?.id_token) {
        token.idToken = account.id_token;
        token.idTokenAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      session.idToken = token.idToken || null;
      session.idTokenAt = token.idTokenAt || 0;
      return session;
    },
  },
};

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
