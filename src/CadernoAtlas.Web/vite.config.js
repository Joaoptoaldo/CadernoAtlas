import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// O bloco `server` vale somente para o servidor de desenvolvimento
// (`npm run dev`): ele não entra no build de produção nem no
// `npm run preview`. O proxy aponta para o perfil `https` da API
// porque os cookies de sessão e antiforgery são `Secure` e a API
// redireciona HTTP para HTTPS; pelo perfil `http` o login não fecha.
// `secure: false` aceita o certificado de desenvolvimento do
// ASP.NET Core, que o Node não reconhece como confiável, e só pode
// existir nesta configuração local de desenvolvimento.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'https://localhost:7130',
        changeOrigin: true,
        secure: false,
      },
    },
  },
})
