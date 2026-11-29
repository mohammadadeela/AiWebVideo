import { lazy, Suspense } from 'react';
import { Redirect, Route, Switch, Router as WouterRouter } from 'wouter';
import { AppErrorBoundary } from '@/components/system/AppErrorBoundary';
import { ConnectionBanner } from '@/components/system/ConnectionBanner';
import { useReturnToOpener } from '@/hooks/use-return-to-opener';
import { PageLoader } from '@/components/system/PageLoader';

const DashboardPage = lazy(() => import('@/pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const PricingPage = lazy(() => import('@/pages/PricingPage').then((module) => ({ default: module.PricingPage })));
const ProfilePage = lazy(() => import('@/pages/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const AdminPage = lazy(() => import('@/pages/AdminPage').then((module) => ({ default: module.AdminPage })));
const StudioIndexPage = lazy(() => import('@/pages/StudioIndexPage').then((module) => ({ default: module.StudioIndexPage })));
const StudioDirectEditorPage = lazy(() => import('@/pages/StudioDirectEditorPage').then((module) => ({ default: module.StudioDirectEditorPage })));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })));
const contentPages = () => import('@/pages/ContentPages');
const AboutPage = lazy(() => contentPages().then((module) => ({ default: module.AboutPage })));
const FaqPage = lazy(() => contentPages().then((module) => ({ default: module.FaqPage })));
const FeaturesPage = lazy(() => contentPages().then((module) => ({ default: module.FeaturesPage })));
const HowItWorksPage = lazy(() => contentPages().then((module) => ({ default: module.HowItWorksPage })));
const PrivacyPage = lazy(() => contentPages().then((module) => ({ default: module.PrivacyPage })));
const TermsPage = lazy(() => contentPages().then((module) => ({ default: module.TermsPage })));
const RefundPolicyPage = lazy(() => contentPages().then((module) => ({ default: module.RefundPolicyPage })));
const AcceptableUsePage = lazy(() => contentPages().then((module) => ({ default: module.AcceptableUsePage })));
const CookiePolicyPage = lazy(() => contentPages().then((module) => ({ default: module.CookiePolicyPage })));
const searchPages = () => import('@/pages/SearchLandingPages');
const UrlToVideoPage = lazy(() => searchPages().then((module) => ({ default: module.UrlToVideoPage })));
const WebsiteVideoGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.WebsiteVideoGeneratorPage })));
const SaasDemoVideoGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.SaasDemoVideoGeneratorPage })));
const ProductPageToVideoPage = lazy(() => searchPages().then((module) => ({ default: module.ProductPageToVideoPage })));
const AiVideoGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.AiVideoGeneratorPage })));
const ProductPhotoGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.ProductPhotoGeneratorPage })));
const ProductVideoGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.ProductVideoGeneratorPage })));
const TalkingVideoGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.TalkingVideoGeneratorPage })));
const InteriorDesignGeneratorPage = lazy(() => searchPages().then((module) => ({ default: module.InteriorDesignGeneratorPage })));
const InteriorDesignWalkthroughVideoPage = lazy(() => searchPages().then((module) => ({ default: module.InteriorDesignWalkthroughVideoPage })));
const RealEstateWalkthroughVideoPage = lazy(() => searchPages().then((module) => ({ default: module.RealEstateWalkthroughVideoPage })));
const HouseWalkthrough3dPage = lazy(() => searchPages().then((module) => ({ default: module.HouseWalkthrough3dPage })));
const ArchitecturalVisualizationPage = lazy(() => searchPages().then((module) => ({ default: module.ArchitecturalVisualizationPage })));
const ArchitectureSitePlacementPage = lazy(() => searchPages().then((module) => ({ default: module.ArchitectureSitePlacementPage })));
const FloorPlanTo3dPage = lazy(() => searchPages().then((module) => ({ default: module.FloorPlanTo3dPage })));
const RoomRedesignAiPage = lazy(() => searchPages().then((module) => ({ default: module.RoomRedesignAiPage })));
const ExamplesPage = lazy(() => searchPages().then((module) => ({ default: module.ExamplesPage })));
const guidePages = () => import('@/pages/GuidesPage');
const WebsiteToVideoGuidePage = lazy(() => guidePages().then((module) => ({ default: module.WebsiteToVideoGuidePage })));
const SaasProductVideoGuidePage = lazy(() => guidePages().then((module) => ({ default: module.SaasProductVideoGuidePage })));
const ProductPageVideoGuidePage = lazy(() => guidePages().then((module) => ({ default: module.ProductPageVideoGuidePage })));
const PromptVideoGuidePage = lazy(() => guidePages().then((module) => ({ default: module.PromptVideoGuidePage })));
const ProductReferencesGuidePage = lazy(() => guidePages().then((module) => ({ default: module.ProductReferencesGuidePage })));
const InteriorDesignGuidePage = lazy(() => guidePages().then((module) => ({ default: module.InteriorDesignGuidePage })));

function Router() {
  return (
    <Switch>
      {/* One page, like a chat app: "/" is the app itself for visitors; signed-in people continue at /dashboard. */}
      <Route path="/" component={DashboardPage} />
      <Route path="/dashboard" component={DashboardPage} />
      <Route path="/app"><Redirect to="/dashboard" /></Route>
      <Route path="/pricing" component={PricingPage} />
      <Route path="/profile" component={ProfilePage} />
      <Route path="/admin/reports" component={AdminPage} />
      <Route path="/admin/:section" component={AdminPage} />
      <Route path="/admin" component={AdminPage} />
      <Route path="/studio/project/:projectId" component={StudioDirectEditorPage} />
      <Route path="/studio" component={StudioIndexPage} />
      <Route path="/studio/idea"><Redirect to="/ai-video-generator" /></Route>
      <Route path="/studio/product"><Redirect to="/product-photo-generator" /></Route>
      <Route path="/studio/scenario"><Redirect to="/talking-video-generator" /></Route>
      <Route path="/studio/interior"><Redirect to="/ai-interior-design-generator" /></Route>
      <Route path="/url-to-video" component={UrlToVideoPage} />
      <Route path="/website-video-generator" component={WebsiteVideoGeneratorPage} />
      <Route path="/saas-demo-video-generator" component={SaasDemoVideoGeneratorPage} />
      <Route path="/product-page-to-video" component={ProductPageToVideoPage} />
      <Route path="/ai-video-generator" component={AiVideoGeneratorPage} />
      <Route path="/product-photo-generator" component={ProductPhotoGeneratorPage} />
      <Route path="/product-video-generator" component={ProductVideoGeneratorPage} />
      <Route path="/talking-video-generator" component={TalkingVideoGeneratorPage} />
      <Route path="/ai-interior-design-generator" component={InteriorDesignGeneratorPage} />
      <Route path="/interior-design-walkthrough-video" component={InteriorDesignWalkthroughVideoPage} />
      <Route path="/real-estate-walkthrough-video" component={RealEstateWalkthroughVideoPage} />
      <Route path="/3d-house-walkthrough" component={HouseWalkthrough3dPage} />
      <Route path="/ai-architectural-visualization" component={ArchitecturalVisualizationPage} />
      <Route path="/architecture-site-placement" component={ArchitectureSitePlacementPage} />
      <Route path="/floor-plan-to-3d" component={FloorPlanTo3dPage} />
      <Route path="/room-redesign-ai" component={RoomRedesignAiPage} />
      <Route path="/examples" component={ExamplesPage} />
      <Route path="/guides/turn-website-into-video" component={WebsiteToVideoGuidePage} />
      <Route path="/guides/saas-product-demo-video" component={SaasProductVideoGuidePage} />
      <Route path="/guides/product-page-video-ads" component={ProductPageVideoGuidePage} />
      <Route path="/guides/create-ai-video-from-prompt" component={PromptVideoGuidePage} />
      <Route path="/guides/product-photos-and-videos-from-images" component={ProductReferencesGuidePage} />
      <Route path="/guides/interior-design-from-photos-and-plans" component={InteriorDesignGuidePage} />
      <Route path="/features" component={FeaturesPage} />
      <Route path="/how-it-works" component={HowItWorksPage} />
      <Route path="/about" component={AboutPage} />
      <Route path="/faq" component={FaqPage} />
      <Route path="/privacy" component={PrivacyPage} />
      <Route path="/terms" component={TermsPage} />
      <Route path="/refund-policy" component={RefundPolicyPage} />
      <Route path="/acceptable-use" component={AcceptableUsePage} />
      <Route path="/cookies" component={CookiePolicyPage} />
      <Route component={NotFoundPage} />
    </Switch>
  );
}

function App() {
  useReturnToOpener();

  return (
    <AppErrorBoundary>
      <ConnectionBanner />
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Suspense fallback={<PageLoader />}><Router /></Suspense>
      </WouterRouter>
    </AppErrorBoundary>
  );
}

export default App;
