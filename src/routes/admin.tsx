import { applyPatch, type Patch } from "@/lib/utils";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import sampleFlyerUrl from "@/assets/sample-flyer.jpg";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import {
  deleteFlyer,
  fetchFlyers,
  fetchFlyerById,
  fetchMerchants,
  fetchProducts,
  fetchStats,
  fetchStoreLocations,
  fetchCategories,
  resolveImageUrl,
  saveHotspotsBatch,
  type ApiFlyer,
  type ApiProduct,
  type Category,
  type DashboardStats,
  type Merchant,
  type StoreLocation,
} from "@/lib/api-client";
import type { Hotspot, HotspotRect } from "@/lib/flyer-storage";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { LoginPage } from "@/components/admin/LoginPage";
import { AdminSidebar, type AdminView } from "@/components/admin/AdminSidebar";
import { EditRecordGate } from "@/components/admin/EditRecordGate";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { DashboardView } from "@/components/admin/DashboardView";
import { EditorView } from "@/components/admin/EditorView";
import { TemplatesView } from "@/components/admin/TemplatesView";
import { StoresView } from "@/components/admin/StoresView";
import { FranchisesView } from "@/components/admin/FranchisesView";
import { FranchiseFormScreen } from "@/components/admin/FranchiseFormScreen";
import { ProductsView } from "@/components/admin/ProductsView";
import { SettingsView } from "@/components/admin/SettingsView";
import { UploadFlyerScreen } from "@/components/admin/UploadFlyerScreen";
import { FlyersView } from "@/components/admin/FlyersView";
import { StoreFormScreen } from "@/components/admin/StoreFormScreen";
import { ProductFormScreen } from "@/components/admin/ProductFormScreen";

export interface AdminSearch {
  view?: AdminView | undefined;
  flyerId?: string | undefined;
  storeId?: string | undefined;
  productId?: string | undefined;
  franchiseId?: string | undefined;
}

const asOptionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;

export const Route = createFileRoute("/admin")({
  validateSearch: (search: Record<string, unknown>): AdminSearch => ({
    view: (search["view"] as AdminView) || "dashboard",
    flyerId: asOptionalString(search["flyerId"]),
    storeId: asOptionalString(search["storeId"]),
    productId: asOptionalString(search["productId"]),
    franchiseId: asOptionalString(search["franchiseId"]),
  }),
  head: () => ({
    meta: [
      { title: "the Swippe Admin" },
      { name: "description", content: "the Swippe Admin Management Portal" },
    ],
  }),
  component: AdminPageWrapper,
});

function AdminPageWrapper() {
  return (
    <AuthProvider>
      <AdminContent />
    </AuthProvider>
  );
}

function AdminContent() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const searchParams = Route.useSearch();
  const navigate = Route.useNavigate();

  const currentView: AdminView = searchParams.view || "dashboard";
  const urlFlyerId = searchParams.flyerId;
  const urlStoreId = searchParams.storeId;
  const urlProductId = searchParams.productId;
  const urlFranchiseId = searchParams.franchiseId;

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [flyersList, setFlyersList] = useState<ApiFlyer[]>([]);
  const [selectedFlyerId, setSelectedFlyerId] = useState<string>(urlFlyerId || "");
  const [catalogProducts, setCatalogProducts] = useState<ApiProduct[]>([]);
  // Products are saved per flyer: the studio only works with the selected flyer's products
  const [flyerProducts, setFlyerProducts] = useState<ApiProduct[]>([]);
  const [merchantsList, setMerchantsList] = useState<Merchant[]>([]);
  const [categoriesList, setCategoriesList] = useState<Category[]>([]);
  const [storeLocationsList, setStoreLocationsList] = useState<StoreLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Editor canvas states
  const [imageUrl, setImageUrl] = useState<string>(sampleFlyerUrl);
  const [imgSize, setImgSize] = useState({ width: 0, height: 0 });
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);

  // View navigation helper
  const handleSelectView = (
    view: AdminView,
    targetFlyerId?: string,
    targetFranchiseId?: string,
    targetStoreId?: string,
  ) => {
    navigate({
      search: (prev) => {
        const next: AdminSearch = {
          ...prev,
          view,
        };
        if (targetFlyerId) {
          next.flyerId = targetFlyerId;
        } else {
          delete next.flyerId;
        }
        if (targetFranchiseId) {
          next.franchiseId = targetFranchiseId;
        } else {
          delete next.franchiseId;
        }
        if (targetStoreId) {
          next.storeId = targetStoreId;
        } else {
          delete next.storeId;
        }
        delete next.productId;
        return next;
      },
      replace: true,
    });
    if (!targetFlyerId) {
      setSelectedFlyerId("");
    }
  };

  const handleFranchiseSaved = (saved: Merchant, isEdit: boolean) => {
    if (isEdit) {
      setMerchantsList((prev) => prev.map((m) => (m.id === saved.id ? saved : m)));
      setStoreLocationsList((prev) =>
        prev.map((loc) => (loc.merchantId === saved.id ? { ...loc, merchant: saved } : loc)),
      );
      setFlyersList((prev) =>
        prev.map((fl) => (fl.merchantId === saved.id ? { ...fl, merchant: saved } : fl)),
      );
    } else {
      setMerchantsList((prev) => [saved, ...prev]);
    }
    fetchStats()
      .then((st) => st && setStats(st))
      .catch(() => {});
    handleSelectView("franchises");
  };

  const handleFranchiseDeleted = (deletedId: string) => {
    setMerchantsList((prev) => prev.filter((m) => m.id !== deletedId));
    setStoreLocationsList((prev) => prev.filter((l) => l.merchantId !== deletedId));
    setFlyersList((prev) => prev.filter((f) => f.merchantId !== deletedId));
    fetchStats()
      .then((st) => st && setStats(st))
      .catch(() => {});
  };

  // Load initial remote data from Neon API
  const loadData = async () => {
    setLoading(true);
    try {
      const [statsData, flyersData, productsData, merchantsData, locationsData, categoriesData] =
        await Promise.all([
          fetchStats().catch(() => null),
          fetchFlyers().catch(() => []),
          fetchProducts().catch(() => []),
          fetchMerchants().catch(() => []),
          fetchStoreLocations().catch(() => []),
          fetchCategories().catch(() => []),
        ]);

      if (statsData) setStats(statsData);
      if (productsData.length > 0) setCatalogProducts(productsData);
      if (merchantsData.length > 0) setMerchantsList(merchantsData);
      if (locationsData.length > 0) setStoreLocationsList(locationsData);
      if (categoriesData.length > 0) setCategoriesList(categoriesData);

      if (flyersData.length > 0) {
        setFlyersList(flyersData);
        if (urlFlyerId) {
          const targetFlyer = flyersData.find((f) => f.id === urlFlyerId);
          if (targetFlyer) {
            setSelectedFlyerId(targetFlyer.id);
            setImageUrl(resolveImageUrl(targetFlyer.flyerImageUrl));
            if (targetFlyer.hotspots) {
              setHotspots(
                targetFlyer.hotspots.map((h) => ({
                  id: h.id,
                  productId: h.productId,
                  x: h.x,
                  y: h.y,
                  width: h.width,
                  height: h.height,
                  priceOverride: h.priceOverride,
                  titleOverride: h.titleOverride,
                })),
              );
            }
          }
        } else {
          setSelectedFlyerId("");
        }
      }
    } catch (e) {
      console.warn("Could not load initial admin data", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      loadData();
    }
  }, [isAuthenticated]);

  // Load the selected flyer's products whenever the studio's flyer changes
  useEffect(() => {
    if (!selectedFlyerId) {
      setFlyerProducts([]);
      return;
    }
    let cancelled = false;
    fetchProducts(undefined, selectedFlyerId)
      .then((list) => {
        if (!cancelled) setFlyerProducts(list);
      })
      .catch(() => {
        if (!cancelled) setFlyerProducts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFlyerId]);

  // Sync selected flyer if URL search param changes
  useEffect(() => {
    if (urlFlyerId && urlFlyerId !== selectedFlyerId && flyersList.length > 0) {
      const flyer = flyersList.find((f) => f.id === urlFlyerId);
      if (flyer) {
        setSelectedFlyerId(flyer.id);
        setImageUrl(resolveImageUrl(flyer.flyerImageUrl));
        setSelectedHotspotId(null);
        if (flyer.hotspots) {
          setHotspots(
            flyer.hotspots.map((h) => ({
              id: h.id,
              productId: h.productId,
              x: h.x,
              y: h.y,
              width: h.width,
              height: h.height,
              priceOverride: h.priceOverride,
              titleOverride: h.titleOverride,
            })),
          );
        }
      }
    } else if (!urlFlyerId && selectedFlyerId) {
      setSelectedFlyerId("");
    }
  }, [urlFlyerId, flyersList, selectedFlyerId]);

  // Read natural image dimensions
  useEffect(() => {
    if (!imageUrl) return;
    const img = new window.Image();
    img.onload = () => setImgSize({ width: img.naturalWidth, height: img.naturalHeight });
    img.src = imageUrl;
  }, [imageUrl]);

  // Select flyer
  const handleSelectFlyer = (id: string) => {
    if (!id) {
      setSelectedFlyerId("");
      navigate({
        search: (prev) => {
          const next = { ...prev };
          delete next.flyerId;
          return next;
        },
        replace: true,
      });
      setSelectedHotspotId(null);
      return;
    }

    const flyer = flyersList.find((f) => f.id === id);
    if (!flyer) return;

    setSelectedFlyerId(id);
    navigate({
      search: (prev) => ({
        ...prev,
        flyerId: id,
      }),
      replace: true,
    });
    setImageUrl(resolveImageUrl(flyer.flyerImageUrl));
    setSelectedHotspotId(null);

    if (flyer.hotspots && flyer.hotspots.length > 0) {
      setHotspots(
        flyer.hotspots.map((h) => ({
          id: h.id,
          productId: h.productId,
          x: h.x,
          y: h.y,
          width: h.width,
          height: h.height,
          priceOverride: h.priceOverride,
          titleOverride: h.titleOverride,
        })),
      );
    } else {
      setHotspots([]);
    }
    toast.info(`Loaded circular: ${flyer.title}`);
  };

  // Hotspot actions
  const handleCreateHotspot = (rect: HotspotRect, productId?: string) => {
    const newId = `hs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultProduct = flyerProducts[0];
    const newHotspot: Hotspot = {
      id: newId,
      productId: productId || defaultProduct?.id || "prod_pepsi",
      ...rect,
    };
    setHotspots((prev) => [...prev, newHotspot]);
    setSelectedHotspotId(newHotspot.id);
    toast.success("Hotspot mapped to circular canvas.");
  };

  const handleUpdateHotspot = (id: string, update: Patch<Hotspot>) => {
    setHotspots((prev) => prev.map((h) => (h.id === id ? applyPatch(h, update) : h)));
  };

  const handleDeleteHotspot = (id: string) => {
    setHotspots((prev) => prev.filter((h) => h.id !== id));
    if (selectedHotspotId === id) setSelectedHotspotId(null);
    toast.info("Hotspot removed.");
  };

  // Save Hotspots to DB
  const handleSaveToDatabase = async () => {
    if (!selectedFlyerId) {
      toast.error("Please select a circular to save hotspots for.");
      return;
    }

    setIsSaving(true);
    try {
      const payload = hotspots.map((h) => ({
        id: h.id,
        productId: h.productId,
        x: Number(h.x.toFixed(4)),
        y: Number(h.y.toFixed(4)),
        width: Number(h.width.toFixed(4)),
        height: Number(h.height.toFixed(4)),
        priceOverride: h.priceOverride ? String(h.priceOverride) : undefined,
        titleOverride: h.titleOverride || undefined,
      }));

      const res = await saveHotspotsBatch(selectedFlyerId, payload);
      toast.success(`Saved ${res.count} hotspots successfully!`);

      // Refresh list
      const refreshed = await fetchFlyers();
      setFlyersList(refreshed);
      const updatedStats = await fetchStats();
      setStats(updatedStats);
    } catch (err: any) {
      toast.error(`Save failed: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  // The server wrote products and hotspots; reload them so a later save keeps them.
  const handleExtractionApplied = async (flyerId: string) => {
    const [flyer, scoped, all] = await Promise.all([
      fetchFlyerById(flyerId),
      fetchProducts(undefined, flyerId),
      fetchProducts(),
    ]);
    setFlyersList((prev) => prev.map((f) => (f.id === flyerId ? flyer : f)));
    setFlyerProducts(scoped);
    setCatalogProducts(all);
    setHotspots(
      (flyer.hotspots ?? []).map((h) => ({
        id: h.id,
        productId: h.productId,
        x: h.x,
        y: h.y,
        width: h.width,
        height: h.height,
        priceOverride: h.priceOverride,
        titleOverride: h.titleOverride,
      })),
    );
  };

  // Delete Flyer
  const handleDeleteFlyer = async (id: string) => {
    if (!confirm("Are you sure you want to delete this circular?")) return;
    try {
      await deleteFlyer(id);
      toast.success("Circular removed.");
      const refreshed = await fetchFlyers();
      setFlyersList(refreshed);
      if (selectedFlyerId === id && refreshed.length > 0) {
        handleSelectFlyer(refreshed[0]?.id ?? "");
      }
    } catch (e: any) {
      toast.error(`Could not delete circular: ${e.message}`);
    }
  };

  const handleFlyerCreatedFromTemplate = (created: ApiFlyer) => {
    setFlyersList((prev) => [created, ...prev]);
    handleSelectFlyer(created.id);
    handleSelectView("editor", created.id);
  };

  // 1. Loading auth state
  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold">
          F
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Verifying administrator session...</span>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated: Render clean login page
  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const currentFlyer = flyersList.find((f) => f.id === selectedFlyerId);
  const storeToEdit = urlStoreId ? storeLocationsList.find((s) => s.id === urlStoreId) : null;
  const productToEdit = urlProductId ? catalogProducts.find((p) => p.id === urlProductId) : null;
  const franchiseToEdit = urlFranchiseId
    ? merchantsList.find((m) => m.id === urlFranchiseId) || null
    : null;

  // 3. Authenticated: Render Admin Portal
  return (
    <SidebarProvider defaultOpen={true}>
      <AdminSidebar
        currentView={currentView}
        onSelectView={handleSelectView}
        flyersCount={flyersList.length}
        productsCount={catalogProducts.length}
        storeLocationsCount={storeLocationsList.length}
        merchantsCount={merchantsList.length}
      />

      <SidebarInset className="flex flex-col flex-1 min-w-0 bg-background overflow-hidden">
        <AdminHeader
          currentView={currentView}
          onSelectView={handleSelectView}
          onOpenUpload={() => handleSelectView("upload-flyer")}
          selectedFlyerTitle={currentFlyer?.title}
        />

        {/* View Switcher */}
        <div className="flex-1 overflow-auto">
          {currentView === "dashboard" && (
            <DashboardView
              stats={stats}
              flyers={flyersList}
              merchantsCount={merchantsList.length}
              storeLocationsCount={storeLocationsList.length}
              loading={loading}
              onSelectFlyerToEdit={(id) => {
                handleSelectFlyer(id);
                handleSelectView("editor", id);
              }}
              onOpenUpload={() => handleSelectView("upload-flyer")}
              onSelectView={handleSelectView}
              onDeleteFlyer={handleDeleteFlyer}
              onFlyerUpdated={(updated) => {
                setFlyersList((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
              }}
            />
          )}

          {currentView === "upload-flyer" && (
            <UploadFlyerScreen
              merchants={merchantsList}
              storeLocations={storeLocationsList}
              onFranchiseCreated={(created) => setMerchantsList((prev) => [created, ...prev])}
              onFlyerCreated={(created) => {
                setFlyersList((prev) => [created, ...prev]);
                handleSelectFlyer(created.id);
                handleSelectView("editor", created.id);
              }}
              onCancel={() => handleSelectView("dashboard")}
            />
          )}

          {currentView === "flyers" && (
            <FlyersView
              flyers={flyersList}
              merchants={merchantsList}
              loading={loading}
              onSelectFlyerToEdit={(id) => {
                handleSelectFlyer(id);
                handleSelectView("editor", id);
              }}
              onDeleteFlyer={handleDeleteFlyer}
              onFlyerUpdated={(updated) => {
                setFlyersList((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
                if (updated.id === selectedFlyerId) {
                  setImageUrl(resolveImageUrl(updated.flyerImageUrl));
                }
              }}
              onOpenUpload={() => handleSelectView("upload-flyer")}
            />
          )}

          {currentView === "editor" && (
            <EditorView
              flyers={flyersList}
              selectedFlyerId={selectedFlyerId}
              onSelectFlyer={handleSelectFlyer}
              catalogProducts={flyerProducts}
              merchants={merchantsList}
              storeLocations={storeLocationsList}
              onProductCreated={(p) => {
                setFlyerProducts((prev) => [p, ...prev]);
                setCatalogProducts((prev) => [p, ...prev]);
              }}
              onProductUpdated={(p) => {
                setFlyerProducts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
                setCatalogProducts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
              }}
              onProductDeleted={(id) => {
                setFlyerProducts((prev) => prev.filter((x) => x.id !== id));
                setCatalogProducts((prev) => prev.filter((x) => x.id !== id));
                setHotspots((prev) => prev.filter((h) => h.productId !== id));
              }}
              hotspots={hotspots}
              selectedHotspotId={selectedHotspotId}
              onSelectHotspot={setSelectedHotspotId}
              onCreateHotspot={handleCreateHotspot}
              onUpdateHotspot={handleUpdateHotspot}
              onDeleteHotspot={handleDeleteHotspot}
              onSaveToDatabase={handleSaveToDatabase}
              isSaving={isSaving}
              onExtractionApplied={handleExtractionApplied}
              onOpenUpload={() => handleSelectView("upload-flyer")}
              imageUrl={imageUrl}
              imgSize={imgSize}
              onFlyerUpdated={(updated) => {
                setFlyersList((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
                if (updated.id === selectedFlyerId) {
                  setImageUrl(resolveImageUrl(updated.flyerImageUrl));
                }
              }}
            />
          )}

          {currentView === "templates" && (
            <TemplatesView
              merchants={merchantsList}
              catalogProducts={catalogProducts}
              onFlyerCreated={handleFlyerCreatedFromTemplate}
              currentFlyer={currentFlyer}
            />
          )}

          {currentView === "franchises" && (
            <FranchisesView
              merchants={merchantsList}
              categories={categoriesList}
              storeLocations={storeLocationsList}
              flyers={flyersList}
              onNavigateToAddFranchise={() => handleSelectView("add-franchise")}
              onNavigateToEditFranchise={(id) =>
                navigate({
                  search: (prev) => ({ ...prev, view: "edit-franchise", franchiseId: id }),
                  replace: true,
                })
              }
              onNavigateToStoresForFranchise={(franchiseId) =>
                navigate({
                  search: (prev) => ({ ...prev, view: "stores", franchiseId }),
                  replace: true,
                })
              }
              onNavigateToAddStoreForFranchise={(franchiseId) =>
                navigate({
                  search: (prev) => ({ ...prev, view: "add-store", franchiseId }),
                  replace: true,
                })
              }
              onFranchiseDeleted={handleFranchiseDeleted}
              onCategoriesUpdated={setCategoriesList}
              loading={loading}
            />
          )}

          {currentView === "add-franchise" && (
            <FranchiseFormScreen
              categories={categoriesList}
              merchants={merchantsList}
              onCategoryCreated={(created) => setCategoriesList((prev) => [...prev, created])}
              onSave={handleFranchiseSaved}
              onCancel={() => handleSelectView("franchises")}
            />
          )}

          {currentView === "edit-franchise" && (
            <EditRecordGate
              record={franchiseToEdit}
              loading={loading}
              noun="franchise"
              onBack={() => handleSelectView("franchises")}
              onRetry={loadData}
            >
              {(record) => (
                <FranchiseFormScreen
                  franchise={record}
                  categories={categoriesList}
                  merchants={merchantsList}
                  onCategoryCreated={(created) => setCategoriesList((prev) => [...prev, created])}
                  onSave={handleFranchiseSaved}
                  onCancel={() => handleSelectView("franchises")}
                />
              )}
            </EditRecordGate>
          )}

          {currentView === "stores" && (
            <StoresView
              merchants={merchantsList}
              storeLocations={storeLocationsList}
              flyers={flyersList}
              initialMerchantId={urlFranchiseId}
              onNavigateToAddStore={() => handleSelectView("add-store")}
              onNavigateToEditStore={(id) =>
                navigate({
                  search: (prev) => ({ ...prev, view: "edit-store", storeId: id }),
                  replace: true,
                })
              }
              onLocationDeleted={(id) =>
                setStoreLocationsList((prev) => prev.filter((l) => l.id !== id))
              }
              loading={loading}
            />
          )}

          {currentView === "add-store" && (
            <StoreFormScreen
              merchants={merchantsList}
              initialMerchantId={urlFranchiseId}
              onFranchiseCreated={(created) => setMerchantsList((prev) => [created, ...prev])}
              onSave={(created) => {
                setStoreLocationsList((prev) => [created, ...prev]);
                handleSelectView("stores");
              }}
              onCancel={() => handleSelectView("stores")}
            />
          )}

          {currentView === "edit-store" && (
            <EditRecordGate
              record={storeToEdit}
              loading={loading}
              noun="store"
              onBack={() => handleSelectView("stores")}
              onRetry={loadData}
            >
              {(record) => (
                <StoreFormScreen
                  storeLocation={record}
                  merchants={merchantsList}
                  initialMerchantId={urlFranchiseId}
                  onFranchiseCreated={(created) => setMerchantsList((prev) => [created, ...prev])}
                  onSave={(updated) => {
                    setStoreLocationsList((prev) =>
                      prev.map((s) => (s.id === updated.id ? updated : s)),
                    );
                    handleSelectView("stores");
                  }}
                  onCancel={() => handleSelectView("stores")}
                />
              )}
            </EditRecordGate>
          )}

          {currentView === "products" && (
            <ProductsView
              products={catalogProducts}
              merchants={merchantsList}
              flyers={flyersList}
              onNavigateToAddProduct={() => handleSelectView("add-product")}
              onNavigateToEditProduct={(id) =>
                navigate({
                  search: (prev) => ({ ...prev, view: "edit-product", productId: id }),
                  replace: true,
                })
              }
              onProductDeleted={(id) =>
                setCatalogProducts((prev) => prev.filter((item) => item.id !== id))
              }
              loading={loading}
            />
          )}

          {currentView === "add-product" && (
            <ProductFormScreen
              merchants={merchantsList}
              flyers={flyersList}
              onSave={(created) => {
                setCatalogProducts((prev) => [created, ...prev]);
                if (created.flyerId && created.flyerId === selectedFlyerId) {
                  setFlyerProducts((prev) => [created, ...prev]);
                }
                handleSelectView("products");
              }}
              onCancel={() => handleSelectView("products")}
            />
          )}

          {currentView === "edit-product" && (
            <EditRecordGate
              record={productToEdit}
              loading={loading}
              noun="product"
              onBack={() => handleSelectView("products")}
              onRetry={loadData}
            >
              {(record) => (
                <ProductFormScreen
                  product={record}
                  merchants={merchantsList}
                  flyers={flyersList}
                  onSave={(updated) => {
                    setCatalogProducts((prev) =>
                      prev.map((p) => (p.id === updated.id ? updated : p)),
                    );
                    setFlyerProducts((prev) =>
                      prev.map((p) => (p.id === updated.id ? updated : p)),
                    );
                    handleSelectView("products");
                  }}
                  onCancel={() => handleSelectView("products")}
                />
              )}
            </EditRecordGate>
          )}

          {currentView === "settings" && <SettingsView />}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
