import { type NextFunction, type Response } from 'express';
import type { AuthRequest } from '../middlewares/auth.middleware.js';
import { uploadInvoice } from './invoice.controller.js';
import { listExpenses, parseExpenseListQuery } from '../services/expense-list.service.js';
import { getExpenseDiotService } from '../services/expense-diot.service.js';
import { getExpenseDiotBatchService } from '../services/expense-diot-batch.service.js';
import type { DiotAjuste, DiotRegionAjuste, DiotTipoTercero } from '../types/expense-diot-batch.types.js';
import { getLegacyDashboardMetricsService } from '../services/legacy-dashboard-metrics.service.js';
import type { GetMetricsFilters } from '../types/invoice-crud.types.js';
import { AppError } from '../utils/AppError.js';
import { optionalInt, optionalString } from '../utils/query.util.js';
import {
  createExpenseService,
  deleteExpenseService,
  getExpenseByIdService,
  updateExpenseService,
} from '../services/expenses-crud.service.js';

/**
 * Lista los gastos del usuario
 * Soporta filtros: profileId, mes, año, tipo, categoria, regimen_fiscal, search (búsqueda por texto), y paginación
 */
export async function getExpenses(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Usuario no autenticado', 401);

    const params = parseExpenseListQuery(req.query as Record<string, unknown>);
    const result = await listExpenses(userId, params);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Agrega los gastos del mes por RFC emisor para la declaración DIOT.
 * El importe es el subtotal, sin IVA. Excluye complementos de pago.
 */
export async function getExpenseDiot(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Usuario no autenticado', 401);

    const profileId = String(req.query.profileId);
    const mes = Number(req.query.mes);
    const año = Number(req.query.año);

    const result = await getExpenseDiotService(userId, { profileId, mes, año });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readTipoTercero(value: unknown): DiotTipoTercero {
  if (value === '04' || value === '05' || value === '15') return value;
  throw new AppError('tipo_tercero inválido', 400);
}

function readRegion(value: unknown): DiotRegionAjuste | null {
  if (value === undefined || value === null) return null;
  if (value === 'norte' || value === 'sur' || value === 'nacional') return value;
  throw new AppError('region inválida', 400);
}

function readAjustes(body: unknown): DiotAjuste[] {
  if (!isRecord(body) || !Array.isArray(body.ajustes)) {
    throw new AppError('ajustes debe ser un arreglo', 400);
  }
  return body.ajustes.map((ajuste) => {
    if (!isRecord(ajuste)) throw new AppError('Ajuste inválido', 400);
    const porcentaje =
      typeof ajuste.iva_no_acreditable_porcentaje === 'number'
        ? ajuste.iva_no_acreditable_porcentaje
        : Number(ajuste.iva_no_acreditable_porcentaje);
    if (!Number.isFinite(porcentaje)) {
      throw new AppError('iva_no_acreditable_porcentaje inválido', 400);
    }
    const manifiesto = ajuste.manifiesto === '02' ? '02' : '01';
    const rfc = typeof ajuste.rfc === 'string' ? ajuste.rfc : '';
    const tipoOperacion = typeof ajuste.tipo_operacion === 'string' ? ajuste.tipo_operacion : '';
    return {
      rfc,
      tipo_tercero: readTipoTercero(ajuste.tipo_tercero),
      tipo_operacion: tipoOperacion,
      region: readRegion(ajuste.region),
      iva_no_acreditable_porcentaje: porcentaje,
      manifiesto,
    };
  });
}

/**
 * Filas de 54 campos para que el frontend arme el TXT de la DIOT 2025.
 */
export async function getExpenseDiotBatch(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Usuario no autenticado', 401);
    const result = await getExpenseDiotBatchService(userId, {
      profileId: String(req.query.profileId),
      mes: Number(req.query.mes),
      año: Number(req.query.año),
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Recalcula el batch con ajustes de captura. No persiste los ajustes.
 */
export async function postExpenseDiotBatch(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Usuario no autenticado', 401);
    if (!isRecord(req.body)) throw new AppError('Solicitud inválida', 400);
    const result = await getExpenseDiotBatchService(
      userId,
      {
        profileId: String(req.body.profileId),
        mes: Number(req.body.mes),
        año: Number(req.body.año),
      },
      readAjustes(req.body)
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Obtiene un gasto por ID
 */
export async function getExpenseById(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const id = req.params.id as string;

    const result = await getExpenseByIdService(userId, id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Crea un gasto manual (no desde XML)
 */
export async function createExpense(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const result = await createExpenseService(userId, req.body);

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Actualiza un gasto existente
 */
export async function updateExpense(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const id = req.params.id as string;

    const result = await updateExpenseService(userId, id, req.body);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Elimina un gasto por ID
 */
export async function deleteExpense(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const userId = req.userId!;
    const id = req.params.id as string;

    const result = await deleteExpenseService(userId, id);

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * @deprecated Usar GET /api/metrics?mes=&año=&profile_id=
 * Obtiene métricas del dashboard en formato legacy (adaptado desde el stack de /api/metrics).
 */
export async function getMetrics(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Usuario no autenticado', 401);

    const profileId = optionalString(req.query.profileId);
    const mes = optionalInt(req.query.mes);
    const año = optionalInt(req.query.año);

    if (mes === undefined || año === undefined) {
      throw new AppError(
        'Los parámetros mes y año son requeridos. Use GET /api/metrics?mes=&año=&profile_id=',
        400
      );
    }

    const filters: GetMetricsFilters = { mes, año };
    profileId !== undefined && (filters.profileId = profileId);

    const result = await getLegacyDashboardMetricsService(userId, filters);

    res.set('Deprecation', 'true');
    res.set('Link', '</api/metrics>; rel="successor-version"');
    res.set(
      'Warning',
      '299 - "GET /api/expenses/metrics está deprecado. Use GET /api/metrics?mes=&año=&profile_id="'
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * Sube un XML de gasto (reutiliza la lógica de uploadInvoice)
 * Este endpoint es un alias/conveniencia para /api/invoices/upload
 * pero específico para gastos
 */
export async function uploadExpense(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  return uploadInvoice(req, res, next);
}
