import "server-only";
import { randomUUID, randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma, hasDatabaseUrl, isProduction, assertDbReady } from "@/lib/prisma";
import { fileDb } from "./file-db";
import type {
	AuthUser,
	B2BApplication,
	BlogPost,
	CartLine,
	ContactMessage,
	Notification,
	Order,
	PaymentStatus,
	Product,
	Review,
	ShippingDetails,
	SiteContent,
	User,
} from "./types";

type OrderLineInput = CartLine & { unitPrice?: number };
const now = () => new Date().toISOString();

export const store = {
	products: {
		list: async (): Promise<Product[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.product.findMany({ where: { active: true } })) as unknown as Product[];
			}
			assertDbReady();
			const items = fileDb.findMany("products", (p) => p.active !== false);
			return items as unknown as Product[];
		},
		all: async (): Promise<Product[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.product.findMany()) as unknown as Product[];
			}
			assertDbReady();
			const items = fileDb.findMany("products");
			return items as unknown as Product[];
		},
		bySlug: async (slug: string): Promise<Product | null> => {
			if (hasDatabaseUrl) {
				const product = await prisma.product.findFirst({
					where: { OR: [{ slug }, { id: slug }] },
				});
				return (product as unknown as Product) || null;
			}
			assertDbReady();
			const item = fileDb.findOne("products", (p) => p.slug === slug || p.id === slug);
			return (item as unknown as Product) || null;
		},
		save: async (input: Partial<Product> & { slug?: string }): Promise<Product> => {
			if (hasDatabaseUrl) {
				const slug = input.slug || (input.id ? (await prisma.product.findUnique({ where: { id: input.id } }))?.slug : undefined) || String(input.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
				const id = input.id || (await prisma.product.findUnique({ where: { slug } }))?.id || `p-${Date.now().toString(36)}`;
				const up = await prisma.product.upsert({
					where: { slug },
					update: { ...input, slug } as unknown as Prisma.ProductUpdateInput,
					create: { ...input, id, slug } as unknown as Prisma.ProductCreateInput,
				});
				return up as unknown as Product;
			}
			assertDbReady();
			const id = input.id || (input.slug ? fileDb.findOne("products", (p) => p.slug === input.slug)?.id : undefined) || `p-${Date.now().toString(36)}`;
			const slug = input.slug || (input.id ? fileDb.findOne("products", (p) => p.id === input.id)?.slug : undefined) || String(input.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
			const existing = (fileDb.findOne("products", (p) => p.id === id || p.slug === slug) || {}) as Record<string, unknown>;
			const item = {
				id,
				slug,
				name: existing.name || input.name || "",
				brand: existing.brand || input.brand || "Queens Care",
				description: existing.description || input.description || "",
				shortDescription: existing.shortDescription || input.shortDescription || "",
				category: existing.category || input.category || "General",
				price: Number(input.price !== undefined ? input.price : (existing.price || 0)),
				mrp: input.mrp !== undefined ? Number(input.mrp) : (existing.mrp ? Number(existing.mrp) : undefined),
				discount: input.discount !== undefined ? Number(input.discount) : (existing.discount ? Number(existing.discount) : undefined),
				stock: Number(input.stock !== undefined ? input.stock : (existing.stock || 0)),
				lowStockThreshold: Number(input.lowStockThreshold !== undefined ? input.lowStockThreshold : (existing.lowStockThreshold || 10)),
				image: input.image || existing.image || "",
				images: input.images || existing.images || (input.image ? [input.image] : []),
				thumbnail: input.thumbnail || existing.thumbnail || input.image || existing.image,
				video: input.video !== undefined ? input.video : existing.video,
				active: input.active !== undefined ? input.active : (existing.active !== false),
				visible: input.visible !== undefined ? input.visible : (existing.visible !== false),
				featured: input.featured !== undefined ? Boolean(input.featured) : Boolean(existing.featured),
				homepageVisible: input.homepageVisible !== undefined ? Boolean(input.homepageVisible) : Boolean(existing.homepageVisible),
				benefits: input.benefits || existing.benefits,
				ingredients: input.ingredients || existing.ingredients,
				usage: input.usage || existing.usage,
				safetyInfo: input.safetyInfo || existing.safetyInfo,
				tags: input.tags || existing.tags,
				searchKeywords: input.searchKeywords || existing.searchKeywords,
				seoTitle: input.seoTitle || existing.seoTitle,
				seoDescription: input.seoDescription || existing.seoDescription,
				altText: input.altText || existing.altText,
				rating: input.rating !== undefined ? input.rating : (existing.rating ?? 5.0),
				reviewCount: input.reviewCount !== undefined ? input.reviewCount : (existing.reviewCount ?? 0),
				createdAt: existing.createdAt || input.createdAt || now(),
				...existing,
				...input,
				updatedAt: now(),
			};
			const updated = fileDb.update("products", { id: String(id), slug: String(slug) }, item as Record<string, unknown>);
			return updated as unknown as Product;
		},
		delete: async (idOrSlug: string): Promise<boolean> => {
			if (hasDatabaseUrl) {
				try {
					await prisma.product.delete({ where: { id: idOrSlug } });
					return true;
				} catch {
					try {
						await prisma.product.delete({ where: { slug: idOrSlug } });
						return true;
					} catch {
						return false;
					}
				}
			}
			assertDbReady();
			const removed = fileDb.remove("products", idOrSlug);
			return Boolean(removed);
		},
		decrementStock: async (slugOrId: string, quantity: number): Promise<boolean> => {
			if (hasDatabaseUrl) {
				const updated = await prisma.product.updateMany({
					where: { OR: [{ slug: slugOrId }, { id: slugOrId }], stock: { gte: quantity } },
					data: { stock: { decrement: quantity } },
				});
				return updated.count > 0;
			}
			assertDbReady();
			const p = fileDb.findOne("products", (x) => x.slug === slugOrId || x.id === slugOrId);
			if (!p || Number(p.stock || 0) < quantity) return false;
			const newStock = Number(p.stock) - quantity;
			fileDb.update("products", { id: String(p.id), slug: String(p.slug) }, { stock: newStock });
			return true;
		},
	},
	users: {
		hasAny: async (): Promise<boolean> => {
			if (hasDatabaseUrl) {
				return (await prisma.user.count()) > 0;
			}
			assertDbReady();
			return fileDb.collection("users").length > 0;
		},
		list: async (query?: { search?: string; status?: string; role?: string }): Promise<AuthUser[]> => {
			if (hasDatabaseUrl) {
				const where: Prisma.UserWhereInput = {};
				if (query?.role) where.role = query.role as Prisma.EnumRoleFilter;
				if (query?.status === "active") where.isActive = true;
				else if (query?.status === "disabled" || query?.status === "deactivated") where.isActive = false;
				if (query?.search) {
					where.OR = [
						{ name: { contains: query.search, mode: "insensitive" } },
						{ email: { contains: query.search, mode: "insensitive" } },
						{ phone: { contains: query.search, mode: "insensitive" } },
					];
				}
				const users = await prisma.user.findMany({ where, orderBy: { createdAt: "desc" } });
				return users as unknown as AuthUser[];
			}
			assertDbReady();
			const all = (fileDb.collection("users") || []) as unknown as AuthUser[];
			return all.filter((u) => {
				if (query?.role && u.role !== query.role) return false;
				const currentStatus = u.status || (u.isActive === false ? "disabled" : "active");
				if (query?.status && currentStatus !== query.status) return false;
				if (query?.search) {
					const s = query.search.toLowerCase();
					const matchName = (u.name || "").toLowerCase().includes(s);
					const matchEmail = (u.email || "").toLowerCase().includes(s);
					const matchPhone = (u.phone || "").toLowerCase().includes(s);
					const matchId = (u.id || "").toLowerCase().includes(s);
					if (!matchName && !matchEmail && !matchPhone && !matchId) return false;
				}
				return true;
			});
		},
		findEmail: async (email: string): Promise<AuthUser | null> => {
			if (hasDatabaseUrl) {
				try {
					const user = await prisma.user.findFirst({
						where: { email: { equals: email, mode: "insensitive" } },
					});
					if (user) {
						// Ensure Prisma stays synchronized if local-db has a newer tokenVersion (e.g. password was reset)
						try {
							const localUser = fileDb.findOne("users", (u) => String(u.email).toLowerCase() === email.toLowerCase()) as unknown as AuthUser | null;
							if (localUser && (localUser.tokenVersion || 0) > (user.tokenVersion || 0) && localUser.passwordHash) {
								const updated = await prisma.user.update({
									where: { id: user.id },
									data: {
										passwordHash: localUser.passwordHash,
										tokenVersion: localUser.tokenVersion,
										role: localUser.role,
										status: localUser.status || "active",
										isActive: localUser.isActive !== false,
									},
								});
								return updated as unknown as AuthUser;
							}
						} catch {}
						return (user as unknown as AuthUser);
					}
				} catch (err) {
					console.error("[store.users.findEmail] Prisma lookup failed:", err);
				}
				// Resilient bootstrap/fallback: if user exists in local-db.json, synchronize to PostgreSQL
				try {
					const localUser = fileDb.findOne("users", (u) => String(u.email).toLowerCase() === email.toLowerCase()) as unknown as AuthUser | null;
					if (localUser && localUser.passwordHash) {
						try {
							const bootstrapped = await prisma.user.upsert({
								where: { email: localUser.email.toLowerCase() },
								update: {
									passwordHash: localUser.passwordHash,
									role: localUser.role,
									tokenVersion: localUser.tokenVersion || 1,
									status: localUser.status || "active",
									isActive: localUser.isActive !== false,
								},
								create: {
									id: localUser.id || `usr-${randomUUID().slice(0, 8)}`,
									email: localUser.email.toLowerCase(),
									name: localUser.name || "User",
									role: localUser.role,
									passwordHash: localUser.passwordHash,
									status: localUser.status || "active",
									isActive: localUser.isActive !== false,
									tokenVersion: localUser.tokenVersion || 1,
								},
							});
							return bootstrapped as unknown as AuthUser;
						} catch {
							return localUser;
						}
					}
				} catch {}
				return null;
			}
			assertDbReady();
			const item = fileDb.findOne("users", (u) => String(u.email).toLowerCase() === email.toLowerCase());
			return (item as unknown as AuthUser) || null;
		},
		byId: async (id: string): Promise<AuthUser | null> => {
			if (hasDatabaseUrl) {
				try {
					const user = await prisma.user.findUnique({ where: { id } });
					if (user) return (user as unknown as AuthUser);
				} catch (err) {
					console.error("[store.users.byId] Prisma lookup failed:", err);
				}
				try {
					const localItem = fileDb.findOne("users", (u) => u.id === id);
					if (localItem) return (localItem as unknown as AuthUser);
				} catch {}
				return null;
			}
			assertDbReady();
			const item = fileDb.findOne("users", (u) => u.id === id);
			return (item as unknown as AuthUser) || null;
		},
		create: async (input: Partial<User> & { passwordHash: string }): Promise<AuthUser> => {
			const status = input.status || "active";
			const isActive = status !== "disabled" && status !== "deactivated";
			const tokenVersion = input.tokenVersion || 1;
			if (hasDatabaseUrl) {
				const user = await prisma.user.create({
					data: {
						id: input.id || `usr-${randomUUID().slice(0, 8)}`,
						email: input.email || "",
						name: input.name || "",
						phone: input.phone || null,
						role: (input.role as "admin" | "customer" | "staff" | "b2b") || "customer",
						passwordHash: input.passwordHash,
						status,
						isActive,
						tokenVersion,
						permissions: Array.isArray(input.permissions) ? input.permissions : [],
					},
				});
				return user as unknown as AuthUser;
			}
			assertDbReady();
			const user = {
				id: input.id || `usr-${randomUUID().slice(0, 8)}`,
				email: input.email || "",
				name: input.name || "",
				phone: input.phone || "",
				role: input.role || "customer",
				status,
				isActive,
				tokenVersion,
				createdAt: now(),
				updatedAt: now(),
				...input,
			};
			fileDb.insert("users", user as Record<string, unknown>);
			return user as unknown as AuthUser;
		},
		update: async (id: string, patch: Record<string, unknown>): Promise<AuthUser | null> => {
			const sanitizedPatch = { ...patch };
			if (patch.status !== undefined) {
				sanitizedPatch.isActive = patch.status !== "disabled" && patch.status !== "deactivated";
			}
			if (hasDatabaseUrl) {
				const u = await prisma.user.update({
					where: { id },
					data: sanitizedPatch as Prisma.UserUpdateInput,
				});
				return u as unknown as AuthUser;
			}
			assertDbReady();
			const updated = fileDb.update("users", id, { ...sanitizedPatch, updatedAt: now() });
			return updated as unknown as AuthUser | null;
		},
	},
	passwordReset: {
		createToken: async (userId: string, email: string): Promise<string> => {
			const token = randomBytes(32).toString("hex");
			const expiresAt = new Date(Date.now() + 3600000).toISOString(); // 1 hour
			if (hasDatabaseUrl) {
				await prisma.emailToken.deleteMany({ where: { userId, type: "reset" } });
				await prisma.emailToken.create({
					data: { userId, token, type: "reset", expiresAt: new Date(expiresAt) },
				});
				return token;
			}
			assertDbReady();
			const existing = fileDb.findMany("passwordResets", (r) => r.userId === userId || r.email === email);
			for (const r of existing) {
				if (r.id) fileDb.remove("passwordResets", String(r.id));
			}
			fileDb.insert("passwordResets", {
				id: `rst-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`,
				userId,
				email,
				token,
				expiresAt,
				used: false,
				createdAt: now(),
			});
			return token;
		},
		verifyToken: async (token: string): Promise<{ userId: string; email: string } | null> => {
			if (hasDatabaseUrl) {
				const emailToken = await prisma.emailToken.findUnique({ where: { token } });
				if (emailToken && emailToken.type === "reset" && !emailToken.used && emailToken.expiresAt > new Date()) {
					const user = await prisma.user.findUnique({ where: { id: emailToken.userId } });
					return user ? { userId: user.id, email: user.email } : null;
				}
				return null;
			}
			assertDbReady();
			const record = fileDb.findOne("passwordResets", (r) => r.token === token);
			if (!record) return null;
			if (record.used) return null;
			if (new Date(String(record.expiresAt)).getTime() <= Date.now()) return null;
			return { userId: String(record.userId), email: String(record.email) };
		},
		consumeToken: async (token: string): Promise<boolean> => {
			if (hasDatabaseUrl) {
				await prisma.emailToken.update({ where: { token }, data: { used: true } });
				return true;
			}
			assertDbReady();
			const record = fileDb.findOne("passwordResets", (r) => r.token === token);
			if (record && record.id) {
				fileDb.update("passwordResets", String(record.id), { used: true, consumedAt: now() });
				return true;
			}
			return false;
		},
	},
	orders: {
		list: async (user?: User): Promise<Order[]> => {
			if (hasDatabaseUrl) {
				const where = !user || user.role === "admin" ? {} : { userId: user.id };
				return (await prisma.order.findMany({
					where,
					include: { lines: { include: { product: true } } },
					orderBy: { createdAt: "desc" },
				})) as unknown as Order[];
			}
			assertDbReady();
			const all = fileDb.findMany("orders");
			if (!user || user.role === "admin") return all as unknown as Order[];
			return all.filter((o) => o.userId === user.id) as unknown as Order[];
		},
		byId: async (id: string): Promise<Order | null> => {
			if (hasDatabaseUrl) {
				return (await prisma.order.findUnique({
					where: { id },
					include: { lines: { include: { product: true } } },
				})) as unknown as Order | null;
			}
			assertDbReady();
			const found = fileDb.findOne("orders", (o) => o.id === id);
			if (found) {
				const allProducts = fileDb.findMany("products");
				const rawLines = Array.isArray(found.lines) ? found.lines : [];
				const enriched = rawLines.map((l: Record<string, unknown>) => {
					const pid = String(l.productId || "");
					const p = allProducts.find((x: Record<string, unknown>) => x.id === pid || x.slug === pid);
					return {
						...l,
						product: p || {
							id: pid,
							name: String(l.name || "Queens Care Formulation"),
							image: String(l.image || "/uploads/logos/queens-care-official-original.png"),
							price: Number(l.unitPrice || 0),
							slug: pid,
						},
					};
				});
				return { ...found, lines: enriched } as unknown as Order;
			}
			return null;
		},
		create: async (
			userId: string,
			lines: OrderLineInput[],
			total: number,
			shipping?: ShippingDetails,
			details?: {
				subtotal?: number;
				discount?: number;
				shippingFee?: number;
				couponCode?: string;
				paymentMethod?: string;
				paymentStatus?: PaymentStatus;
				trackingCode?: string;
				courier?: string;
				notes?: string;
				prescriptionKey?: string;
				prescriptionFilename?: string;
				prescriptionStatus?: string;
				prescriptionNotes?: string;
				donationAmount?: number;
				invoiceNo?: string;
			}
		): Promise<Order> => {
			const trackingCode = details?.trackingCode || `QC${Math.floor(100000 + Math.random() * 899999)}`;
			const subtotal = details?.subtotal !== undefined ? details.subtotal : total;
			const discount = details?.discount || 0;
			const shippingFee = details?.shippingFee || 0;
			const paymentMethod = details?.paymentMethod || "cod";
			const paymentStatus = details?.paymentStatus || (paymentMethod === "cod" ? "cod_pending" : "pending");
			const prescriptionKey = details?.prescriptionKey;
			const prescriptionFilename = details?.prescriptionFilename;
			const prescriptionStatus = details?.prescriptionStatus || (prescriptionKey ? "submitted" : "not_submitted");
			const prescriptionNotes = details?.prescriptionNotes;

			if (hasDatabaseUrl) {
				// Interactive transaction ensures atomicity across order creation, inventory decrement, and coupon usage
				return await prisma.$transaction(async (tx) => {
					const resolvedLines: Array<{ productId: string; quantity: number; unitPrice: number }> = [];

					for (const line of lines) {
						const prod = await tx.product.findFirst({
							where: { OR: [{ slug: line.productId }, { id: line.productId }] },
						});
						if (!prod) {
							throw new Error(`Product ${line.productId} not found during order placement.`);
						}
						if (!prod.preorderEnabled) {
							if (prod.stock < line.quantity) {
								throw new Error(`Insufficient stock for ${prod.name}. Available: ${prod.stock}`);
							}
							await tx.product.update({
								where: { id: prod.id },
								data: { stock: { decrement: line.quantity } },
							});
							await tx.inventoryTransaction.create({
								data: {
									productId: prod.id,
									productName: prod.name,
									sku: prod.sku || prod.slug,
									type: "ORDER",
									quantity: -line.quantity,
									qtyBefore: prod.stock,
									qtyAfter: prod.stock - line.quantity,
									reason: "Customer order checkout",
									actor: userId,
								},
							});
						}
						resolvedLines.push({
							productId: prod.id,
							quantity: line.quantity,
							unitPrice: line.unitPrice ?? prod.price,
						});
					}

					const order = await tx.order.create({
						data: {
							id: `QC-${Date.now().toString(36).toUpperCase()}`,
							userId,
							subtotal,
							discount,
							shippingFee,
							tax: 0,
							total,
							status: "pending",
							paymentStatus,
							paymentMethod,
							couponCode: details?.couponCode,
							trackingCode,
							courier: details?.courier,
							notes: details?.notes,
							prescriptionKey,
							prescriptionFilename,
							prescriptionStatus,
							prescriptionNotes,
							donationAmount: details?.donationAmount || 0,
							invoiceNo: details?.invoiceNo,
							shipping: (shipping as Prisma.InputJsonValue) || Prisma.JsonNull,
							lines: {
								create: resolvedLines,
							},
						},
						include: { lines: { include: { product: true } } },
					});

					if (details?.couponCode) {
						const normCode = details.couponCode.toUpperCase();
						const coupon = await tx.coupon.findUnique({ where: { code: normCode } });
						if (coupon) {
							await tx.coupon.update({
								where: { id: coupon.id },
								data: { usedCount: { increment: 1 } },
							});
							await tx.couponUsage.create({
								data: {
									couponId: coupon.id,
									userId,
									orderId: order.id,
									discount,
								},
							});
						}
					}

					return order as unknown as Order;
				});
			}

			assertDbReady();
			const item: Order = {
				id: `QC-${Date.now().toString(36).toUpperCase()}`,
				userId,
				lines,
				subtotal,
				discount,
				couponCode: details?.couponCode,
				shippingFee,
				tax: 0,
				total,
				status: "pending",
				paymentStatus,
				paymentMethod,
				trackingCode,
				prescriptionKey,
				prescriptionFilename,
				prescriptionStatus,
				prescriptionNotes,
				createdAt: now(),
				shipping,
				notes: details?.notes,
			};
			fileDb.insert("orders", item as unknown as Record<string, unknown>);
			return item;
		},
		update: async (id: string, patch: Partial<Order>): Promise<Order | null> => {
			if (hasDatabaseUrl) {
				const u = await prisma.order.update({
					where: { id },
					data: patch as unknown as Prisma.OrderUpdateInput,
					include: { lines: { include: { product: true } } },
				});
				return u as unknown as Order;
			}
			assertDbReady();
			const updated = fileDb.update("orders", id, patch as Record<string, unknown>);
			return updated as unknown as Order | null;
		},
		findRecentDuplicate: async (userId: string, linesKey: string, total: number): Promise<Order | null> => {
			const cutoffMs = Date.now() - 10 * 60 * 1000;
			if (hasDatabaseUrl) {
				const orders = (await prisma.order.findMany({
					where: { userId, status: "pending", total, createdAt: { gte: new Date(cutoffMs) } },
					include: { lines: { include: { product: true } } },
				})) as unknown as Array<{ id: string; lines: Array<{ quantity: number; product: { slug: string } }> }>;
				const hit = orders.find((o) => o.lines.map((l) => `${l.product.slug}:${l.quantity}`).sort().join("|") === linesKey);
				return (hit as unknown as Order) || null;
			}
			assertDbReady();
			const all = fileDb.findMany("orders");
			const match = all.find((o) => {
				const lines = (o.lines as OrderLineInput[]) || [];
				return (
					o.userId === userId &&
					o.status === "pending" &&
					Number(o.total) === total &&
					new Date(String(o.createdAt)).getTime() >= cutoffMs &&
					lines.map((l) => `${l.productId}:${l.quantity}`).sort().join("|") === linesKey
				);
			});
			return (match as unknown as Order) || null;
		},
	},
	content: {
		list: async (): Promise<SiteContent[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.content.findMany()) as unknown as SiteContent[];
			}
			assertDbReady();
			return fileDb.findMany("content") as unknown as SiteContent[];
		},
		get: async (key: string): Promise<SiteContent | null> => {
			if (hasDatabaseUrl) {
				const c = await prisma.content.findUnique({ where: { key } });
				return (c as unknown as SiteContent) || null;
			}
			assertDbReady();
			return (fileDb.findOne("content", (c) => c.key === key) as unknown as SiteContent) || null;
		},
		save: async (key: string, value: unknown): Promise<SiteContent> => {
			if (hasDatabaseUrl) {
				const c = await prisma.content.upsert({
					where: { key },
					update: { value: value as Prisma.InputJsonValue },
					create: { key, value: value as Prisma.InputJsonValue },
				});
				return c as unknown as SiteContent;
			}
			assertDbReady();
			const record = fileDb.update("content", { key }, { key, value });
			return record as unknown as SiteContent;
		},
	},
	posts: {
		list: async (draft = false): Promise<BlogPost[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.blogPost.findMany({
					where: draft ? {} : { published: true, visible: true },
					orderBy: { createdAt: "desc" },
				})) as unknown as BlogPost[];
			}
			assertDbReady();
			const all = fileDb.findMany("blogPosts");
			const filtered = all.filter((p) => draft || (p.published !== false && p.visible !== false));
			return filtered.sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime()) as unknown as BlogPost[];
		},
		bySlug: async (slug: string): Promise<BlogPost | null> => {
			if (hasDatabaseUrl) {
				const post = await prisma.blogPost.findFirst({
					where: { OR: [{ slug }, { id: slug }] },
				});
				return (post as unknown as BlogPost) || null;
			}
			assertDbReady();
			const found = fileDb.findOne("blogPosts", (p) => p.slug === slug || p.id === slug);
			return (found as unknown as BlogPost) || null;
		},
		save: async (input: Partial<BlogPost>): Promise<BlogPost> => {
			const slug = String(input.slug || (input.id ? (await prisma.blogPost.findUnique({ where: { id: input.id } }))?.slug : undefined) || String(input.title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-"));
			const id = String(input.id || (await prisma.blogPost.findUnique({ where: { slug } }))?.id || `bp-${Date.now().toString(36)}`);
			if (hasDatabaseUrl) {
				const { id: _ignored, ...data } = input;
				const up = await prisma.blogPost.upsert({
					where: { slug },
					update: { ...data, slug } as Prisma.BlogPostUpdateInput,
					create: { ...data, id, slug } as Prisma.BlogPostCreateInput,
				});
				return up as unknown as BlogPost;
			}
			assertDbReady();
			const existing = (fileDb.findOne("blogPosts", (p) => p.id === id || p.slug === slug) || {}) as Record<string, unknown>;
			const record = {
				id,
				slug,
				title: input.title || existing.title || "",
				excerpt: input.excerpt || existing.excerpt || "",
				body: input.body || input.content || existing.body || existing.content || "",
				content: input.content || input.body || existing.content || existing.body || "",
				category: input.category || existing.category || "Wellness notes",
				tags: input.tags || existing.tags || "",
				author: input.author || existing.author || "Queens Care Research Team",
				readTime: input.readTime || existing.readTime || "5 min read",
				image: input.image || existing.image || "",
				images: input.images || existing.images || "",
				videoUrl: input.videoUrl !== undefined ? input.videoUrl : existing.videoUrl,
				videoTitle: input.videoTitle !== undefined ? input.videoTitle : existing.videoTitle,
				featured: input.featured !== undefined ? Boolean(input.featured) : Boolean(existing.featured),
				seoTitle: input.seoTitle || existing.seoTitle || input.title || existing.title,
				seoDescription: input.seoDescription || existing.seoDescription || input.excerpt || existing.excerpt,
				ogImage: input.ogImage || existing.ogImage || input.image || existing.image,
				published: input.published !== undefined ? Boolean(input.published) : (existing.published !== false),
				visible: input.visible !== undefined ? Boolean(input.visible) : (existing.visible !== false),
				createdAt: existing.createdAt || input.createdAt || now(),
				...existing,
				...input,
				updatedAt: now(),
			};
			if (input.content && !record.body) record.body = input.content;
			if (input.body && !record.content) record.content = input.body;
			const saved = fileDb.update("blogPosts", { id: String(id), slug: String(slug) }, record as Record<string, unknown>);
			return saved as unknown as BlogPost;
		},
		delete: async (idOrSlug: string): Promise<boolean> => {
			if (hasDatabaseUrl) {
				try {
					await prisma.blogPost.delete({ where: { id: idOrSlug } });
					return true;
				} catch {
					try {
						await prisma.blogPost.delete({ where: { slug: idOrSlug } });
						return true;
					} catch {
						return false;
					}
				}
			}
			assertDbReady();
			const removed = fileDb.remove("blogPosts", idOrSlug);
			return Boolean(removed);
		},
	},
	contacts: {
		create: async (input: Partial<ContactMessage>): Promise<ContactMessage> => {
			if (hasDatabaseUrl) {
				const res = await prisma.contactMessage.create({
					data: {
						id: `QC-CNT-${Date.now().toString(36).toUpperCase()}`,
						name: input.name || "",
						email: input.email || "",
						subject: input.subject || "General Inquiry",
						message: input.message || "",
						read: false,
					},
				});
				return res as unknown as ContactMessage;
			}
			assertDbReady();
			const record = fileDb.insert("contactEnquiries", {
				id: `QC-CNT-${Date.now().toString(36).toUpperCase()}`,
				status: "new",
				createdAt: new Date().toISOString(),
				...input,
			});
			return record as unknown as ContactMessage;
		},
	},
	applications: {
		all: async (): Promise<B2BApplication[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.b2BApplication.findMany({ orderBy: { createdAt: "desc" } })) as unknown as B2BApplication[];
			}
			assertDbReady();
			return fileDb.findMany("b2bApplications") as unknown as B2BApplication[];
		},
		create: async (input: Partial<B2BApplication>): Promise<B2BApplication> => {
			if (hasDatabaseUrl) {
				const created = await prisma.b2BApplication.create({
					data: input as unknown as Prisma.B2BApplicationCreateInput,
				});
				return created as unknown as B2BApplication;
			}
			assertDbReady();
			const item = fileDb.insert("b2bApplications", { ...input, status: "pending" });
			return item as unknown as B2BApplication;
		},
	},
	reviews: {
		list: async (productId?: string): Promise<Review[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.review.findMany({
					where: {
						...(productId ? { OR: [{ productId }, { product: { slug: productId } }] } : {}),
						visible: true,
					},
					include: { user: true, product: true },
					orderBy: { createdAt: "desc" },
				})) as unknown as Review[];
			}
			assertDbReady();
			let idMatch = productId ? String(productId) : undefined;
			let slugMatch = productId ? String(productId) : undefined;
			if (productId) {
				const prod = fileDb.findOne("products", (p) => p.id === productId || p.slug === productId);
				if (prod) {
					idMatch = String(prod.id);
					slugMatch = String(prod.slug);
				}
			}
			const all = fileDb.findMany("reviews", (r) => !productId || r.productId === idMatch || r.productId === slugMatch || r.productSlug === slugMatch);
			return all.filter((r) => r.visible !== false) as unknown as Review[];
		},
		all: async (): Promise<Review[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.review.findMany({
					include: { user: true, product: true },
					orderBy: { createdAt: "desc" },
				})) as unknown as Review[];
			}
			assertDbReady();
			return fileDb.findMany("reviews") as unknown as Review[];
		},
		create: async (input: Partial<Review> & Record<string, unknown>): Promise<Review> => {
			if (hasDatabaseUrl) {
				let resolvedProductId = input.productId || "";
				if (resolvedProductId) {
					const prod = await prisma.product.findFirst({
						where: { OR: [{ id: resolvedProductId }, { slug: resolvedProductId }] },
					});
					if (prod) resolvedProductId = prod.id;
				}
				const bodyText = String((input as Record<string, unknown>).comment || input.body || "Great product");
				const authorName = String((input as Record<string, unknown>).author || (input as Record<string, unknown>).customerName || "Customer");
				const r = await prisma.review.create({
					data: {
						id: `rev-${Date.now().toString(36)}`,
						productId: resolvedProductId,
						userId: input.userId || "usr-admin-1",
						rating: Number(input.rating || 5),
						title: input.title || "Product Review",
						body: bodyText,
						verified: Boolean(input.verified),
						visible: input.visible !== false,
					},
					include: { user: true, product: true },
				});
				return r as unknown as Review;
			}
			assertDbReady();
			let prod = null;
			if (input.productId) {
				prod = fileDb.findOne("products", (p) => p.id === input.productId || p.slug === input.productId);
			}
			const prodId = prod?.id || input.productId;
			const prodSlug = prod?.slug || input.productSlug || input.productId;
			const item = fileDb.insert("reviews", {
				id: `rev-${Date.now().toString(36)}`,
				visible: input.visible !== undefined ? Boolean(input.visible) : true,
				helpful: 0,
				verified: Boolean(input.verified),
				createdAt: new Date().toISOString(),
				productSlug: prodSlug,
				product: prod ? { id: prod.id, name: prod.name, slug: prod.slug } : null,
				user: { name: (input as Record<string, unknown>).customerName || input.author || "Customer" },
				...input,
			});
			return item as unknown as Review;
		},
		update: async (reviewId: string, data: Record<string, unknown>) => {
			if (hasDatabaseUrl) {
				return await prisma.review.update({ where: { id: reviewId }, data: data as never });
			}
			assertDbReady();
			return fileDb.update("reviews", reviewId, data);
		},
		updateVisibility: async (reviewId: string, visible: boolean) => {
			if (hasDatabaseUrl) {
				return await prisma.review.update({ where: { id: reviewId }, data: { visible } });
			}
			assertDbReady();
			return fileDb.update("reviews", reviewId, { visible });
		},
		delete: async (reviewId: string): Promise<boolean> => {
			if (hasDatabaseUrl) {
				await prisma.review.delete({ where: { id: reviewId } });
				return true;
			}
			assertDbReady();
			return Boolean(fileDb.remove("reviews", reviewId));
		},
	},
	notifications: {
		list: async (userId: string): Promise<Notification[]> => {
			if (hasDatabaseUrl) {
				return (await prisma.notification.findMany({
					where: { userId },
					orderBy: { createdAt: "desc" },
				})) as unknown as Notification[];
			}
			assertDbReady();
			return [];
		},
		create: async (userId: string, title: string, body: string, type = "info"): Promise<Notification> => {
			if (hasDatabaseUrl) {
				return (await prisma.notification.create({
					data: { userId, title, body, type },
				})) as unknown as Notification;
			}
			assertDbReady();
			return { id: randomUUID(), userId, title, body, type, read: false, createdAt: now() };
		},
	},
	settings: {
		get: async (key: string) => {
			if (hasDatabaseUrl) {
				return await prisma.setting.findUnique({ where: { key } });
			}
			assertDbReady();
			return fileDb.findOne("settings", (s) => s.key === key);
		},
		set: async (key: string, value: unknown, group = "general") => {
			if (hasDatabaseUrl) {
				return await prisma.setting.upsert({
					where: { key },
					update: { value: value as never, group },
					create: { key, value: value as never, group },
				});
			}
			assertDbReady();
			return fileDb.update("settings", { key }, { key, value, group });
		},
		all: async () => {
			if (hasDatabaseUrl) {
				return await prisma.setting.findMany({ orderBy: { group: "asc" } });
			}
			assertDbReady();
			return fileDb.findMany("settings");
		},
	},
	wishlist: {
		get: async (userId: string): Promise<string[]> => {
			if (hasDatabaseUrl) {
				const items = await prisma.wishlistItem.findMany({ where: { userId } });
				return items.map((w: { productId: string }) => w.productId);
			}
			assertDbReady();
			return fileDb.findMany("wishlistItems", (w) => w.userId === userId).map((w) => String(w.productId));
		},
		getItemsWithProducts: async (userId: string): Promise<Product[]> => {
			const ids = await store.wishlist.get(userId);
			const all = await store.products.all();
			return ids
				.map((id) => all.find((p) => p.id === id || p.slug === id))
				.filter(Boolean) as Product[];
		},
		add: async (userId: string, productId: string): Promise<string[]> => {
			if (hasDatabaseUrl) {
				const existing = await prisma.wishlistItem.findUnique({
					where: { userId_productId: { userId, productId } },
				});
				if (!existing) {
					await prisma.wishlistItem.create({ data: { userId, productId } });
				}
				const items = await prisma.wishlistItem.findMany({ where: { userId } });
				return items.map((w: { productId: string }) => w.productId);
			}
			assertDbReady();
			const existing = fileDb.findOne("wishlistItems", (w) => w.userId === userId && w.productId === productId);
			if (!existing) {
				fileDb.insert("wishlistItems", {
					id: `wl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
					userId,
					productId,
					createdAt: now(),
				});
			}
			return fileDb.findMany("wishlistItems", (w) => w.userId === userId).map((w) => String(w.productId));
		},
		remove: async (userId: string, productId: string): Promise<string[]> => {
			if (hasDatabaseUrl) {
				await prisma.wishlistItem.deleteMany({
					where: { userId, productId },
				});
				const items = await prisma.wishlistItem.findMany({ where: { userId } });
				return items.map((w: { productId: string }) => w.productId);
			}
			assertDbReady();
			const existing = fileDb.findOne("wishlistItems", (w) => w.userId === userId && w.productId === productId);
			if (existing) {
				fileDb.remove("wishlistItems", String(existing.id));
			}
			return fileDb.findMany("wishlistItems", (w) => w.userId === userId).map((w) => String(w.productId));
		},
		toggle: async (userId: string, productId: string): Promise<string[]> => {
			if (hasDatabaseUrl) {
				const existing = await prisma.wishlistItem.findUnique({
					where: { userId_productId: { userId, productId } },
				});
				if (existing) {
					await prisma.wishlistItem.delete({ where: { id: existing.id } });
				} else {
					await prisma.wishlistItem.create({ data: { userId, productId } });
				}
				const items = await prisma.wishlistItem.findMany({ where: { userId } });
				return items.map((w: { productId: string }) => w.productId);
			}
			assertDbReady();
			const existing = fileDb.findOne("wishlistItems", (w) => w.userId === userId && w.productId === productId);
			if (existing) {
				fileDb.remove("wishlistItems", String(existing.id));
			} else {
				fileDb.insert("wishlistItems", {
					id: `wl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
					userId,
					productId,
					createdAt: now(),
				});
			}
			return fileDb.findMany("wishlistItems", (w) => w.userId === userId).map((w) => String(w.productId));
		},
	},
};

export default store;
