import { Navigate, Routes, Route, useLocation, useParams } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { lazy, Suspense, useEffect } from 'react';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { initialAuthenticatedPath } from '@/components/admin/console/consoleNavigation';
import { isStudentAreaPath, legacyHomeTarget } from '@/lib/appPaths';
import { PrivateRoute, PublicRoute } from '@/routes/PrivateRoute';
import { PageLoading } from '@/components/shared/PageLoading';
import { pararLeitura } from '@/lib/leituraVoz';
const Landing = lazy(() => import('@/pages/Landing'));
const Login = lazy(() => import('@/pages/Login'));
const Home = lazy(() => import('@/pages/Home'));
const AdminConsole = lazy(() => import('@/pages/AdminConsole'));
const AdminGridPreview = import.meta.env.DEV ? lazy(() => import('@/pages/AdminGridPreview')) : null;
const InviteRegister = lazy(() => import('@/pages/InviteRegister'));
const StudentPasswordReset = lazy(() => import('@/pages/StudentPasswordReset'));
const MfaRecovery = lazy(() => import('@/pages/MfaRecovery'));
const TrialRegister = lazy(() => import('@/pages/TrialRegister'));
const TrialExpired = lazy(() => import('@/pages/TrialExpired'));
const CheckEmail = lazy(() => import('@/pages/EmailVerification').then((module) => ({ default: module.CheckEmail })));
const ConfirmEmail = lazy(() => import('@/pages/EmailVerification').then((module) => ({ default: module.ConfirmEmail })));
const PrivacyPage = lazy(() => import('@/pages/LegalPages').then((module) => ({ default: module.PrivacyPage })));
const TermsPage = lazy(() => import('@/pages/LegalPages').then((module) => ({ default: module.TermsPage })));
const NotFoundPage = lazy(() => import('@/pages/LegalPages').then((module) => ({ default: module.NotFoundPage })));
const CertificadoAlunoPage = lazy(() => import('@/pages/Certificado').then((module) => ({ default: module.CertificadoAlunoPage })));
const AoVivoApresentacao = lazy(() => import('@/pages/AoVivoApresentacao'));
const CertificadoGestaoPage = lazy(() => import('@/pages/Certificado').then((module) => ({ default: module.CertificadoGestaoPage })));
const VerificarCertificadoPage = lazy(() => import('@/pages/Certificado').then((module) => ({ default: module.VerificarCertificadoPage })));
const ConfirmarResponsavelPage = lazy(() => import('@/pages/Responsavel').then((module) => ({ default: module.ConfirmarResponsavelPage })));
const DescadastrarResponsavelPage = lazy(() => import('@/pages/Responsavel').then((module) => ({ default: module.DescadastrarResponsavelPage })));
const RelatorioResponsavelPage = lazy(() => import('@/pages/Responsavel').then((module) => ({ default: module.RelatorioResponsavelPage })));
const DescadastrarRelatorioPage = lazy(() => import('@/pages/RelatorioEmail').then((module) => ({ default: module.DescadastrarRelatorioPage })));
export default function App() {
    const location = useLocation();
    // Leitura em voz alta não atravessa a troca de página.
    useEffect(() => { pararLeitura(); }, [location.pathname]);
    // A transicao de rota anima por area. Sem isso, navegar entre secoes do aluno
    // (/ranking -> /aprender) remontaria a Home inteira a cada aba.
    const animationKey = location.pathname.includes('/certificados/') ? location.pathname : isStudentAreaPath(location.pathname) ? 'student' : location.pathname.startsWith('/admin') ? '/admin' : location.pathname;
    return (<AnimatePresence mode="wait">
      <Routes location={location} key={animationKey}>
        <Route path="/" element={<Suspense fallback={<PageLoading />}><Landing /></Suspense>}/>
        {/* /start foi aposentada (D20); links antigos caem na landing. */}
        <Route path="/start" element={<Navigate to="/" replace />}/>
        <Route path="/login" element={<PublicRoute><Suspense fallback={<PageLoading />}><Login /></Suspense></PublicRoute>}/>
        {/* Volta do "Entrar com Google" (login pela escola): o código vai ao backend e sai da URL. */}
        <Route path="/login/google" element={<PublicRoute><Suspense fallback={<PageLoading />}><Login googleReturn /></Suspense></PublicRoute>}/>
        <Route path="/home/admin" element={<PrivateRoute><LegacyAdminRedirect /></PrivateRoute>}/>
        <Route path="/home/admin/*" element={<PrivateRoute><LegacyAdminRedirect /></PrivateRoute>}/>
        {/* Area do aluno: uma Home so para todas as secoes. Ela le a secao da URL, sem Outlet. */}
        <Route element={<PrivateRoute><Suspense fallback={<PageLoading />}><Home /></Suspense></PrivateRoute>}>
          <Route path="/inicio"/>
          <Route path="/aprender"/>
          <Route path="/aprender/:moduloRef"/>
          <Route path="/aprender/:moduloRef/:aulaRef"/>
          <Route path="/jogos"/>
          <Route path="/ranking"/>
          <Route path="/conquistas"/>
          <Route path="/perfil"/>
        </Route>
        {/* Certificado em página própria (sem o menu do aluno ou do console) para imprimir em A4. */}
        <Route path="/perfil/certificados/:id" element={<PrivateRoute><Suspense fallback={<PageLoading />}><CertificadoAlunoPage /></Suspense></PrivateRoute>}/>
        <Route path="/admin/certificados/:id" element={<PrivateRoute><Suspense fallback={<PageLoading />}><CertificadoGestaoPage /></Suspense></PrivateRoute>}/>
        <Route path="/certificado/verificar" element={<Suspense fallback={<PageLoading />}><VerificarCertificadoPage /></Suspense>}/>
        <Route path="/certificado/verificar/:codigo" element={<Suspense fallback={<PageLoading />}><VerificarCertificadoPage /></Suspense>}/>
        {/* Responsável (sem login): confirmar e descadastrar com o token no fragmento; relatório só leitura. */}
        <Route path="/responsavel/confirmar" element={<Suspense fallback={<PageLoading />}><ConfirmarResponsavelPage /></Suspense>}/>
        <Route path="/responsavel/descadastrar" element={<Suspense fallback={<PageLoading />}><DescadastrarResponsavelPage /></Suspense>}/>
        <Route path="/responsavel/relatorio/:token" element={<Suspense fallback={<PageLoading />}><RelatorioResponsavelPage /></Suspense>}/>
        {/* Relatórios agendados (R7): descadastro de um clique, sem login, com o token no fragmento. */}
        <Route path="/relatorios/descadastrar" element={<Suspense fallback={<PageLoading />}><DescadastrarRelatorioPage /></Suspense>}/>
        {/* Links antigos (/home/...) seguem funcionando e caem no caminho novo. */}
        <Route path="/home/*" element={<LegacyHomeRedirect />}/>
        {/* Modo ao vivo (J5): apresentação em tela cheia para o projetor, sem o menu do console. */}
        <Route path="/admin/ao-vivo/:salaId" element={<PrivateRoute><Suspense fallback={<PageLoading />}><AoVivoApresentacao /></Suspense></PrivateRoute>}/>
        <Route path="/admin/*" element={<PrivateRoute><Suspense fallback={<PageLoading />}><AdminConsole /></Suspense></PrivateRoute>}/>
        {AdminGridPreview && <Route path="/__dev/admin-grid" element={<Suspense fallback={<PageLoading />}><AdminGridPreview /></Suspense>}/>}
        <Route path="/cadastro" element={<Suspense fallback={<PageLoading />}>
            <InviteRegister />
          </Suspense>}/>
        <Route path="/cadastro/:token" element={<LegacyInviteRedirect />}/>
        <Route path="/recuperar-acesso" element={<Suspense fallback={<PageLoading />}><StudentPasswordReset /></Suspense>}/>
        <Route path="/recuperar-mfa" element={<Suspense fallback={<PageLoading />}><MfaRecovery /></Suspense>}/>
        <Route path="/teste-gratuito" element={<PublicRoute><Suspense fallback={<PageLoading />}><TrialRegister /></Suspense></PublicRoute>}/>
        <Route path="/verifique-email" element={<Suspense fallback={<PageLoading />}><CheckEmail /></Suspense>}/>
        <Route path="/confirmar-email" element={<Suspense fallback={<PageLoading />}><ConfirmEmail /></Suspense>}/>
        <Route path="/teste-encerrado" element={<Suspense fallback={<PageLoading />}><TrialExpired /></Suspense>}/>
        <Route path="/privacidade" element={<Suspense fallback={<PageLoading />}><PrivacyPage /></Suspense>}/>
        <Route path="/termos" element={<Suspense fallback={<PageLoading />}><TermsPage /></Suspense>}/>
        <Route path="*" element={<Suspense fallback={<PageLoading />}><NotFoundPage /></Suspense>}/>
      </Routes>
    </AnimatePresence>);
}

function LegacyInviteRedirect() {
  const { token } = useParams();
  return <Navigate to={`/cadastro#${token ?? ''}`} replace />;
}

function LegacyHomeRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={{ pathname: legacyHomeTarget(pathname), search, hash }} replace />;
}

function LegacyAdminRedirect() {
  const { user } = useCurrentUser();
  return <Navigate to={initialAuthenticatedPath(user)} replace />;
}
