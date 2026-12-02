import { Router, type IRouter } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { body, param, query } from 'express-validator';
import {
  getExpenses,
  getExpenseDiot,
  getExpenseDiotBatch,
  postExpenseDiotBatch,
  getExpenseById,
  createExpense,
  updateExpense,
  deleteExpense,
  uploadExpense,
  getMetrics,
} from '../controllers/expense.controller.js';
import { authenticateToken } from '../middlewares/auth.middleware.js';
import { validateExpenseLimit } from '../middlewares/plan-limits.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';

const router: IRouter = Router();

router.use(authenticateToken);

const xmlUploadLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Demasiadas solicitudes para procesar XML. Intenta nuevamente en unos minutos.',
  keyGenerator: (req) => {
    const userId = (req as { userId?: string }).userId;
    const ip = req.ip ?? req.socket.remoteAddress ?? '0.0.0.0';
    return userId || ipKeyGenerator(ip);
  },
  skip: (req) => req.method === 'OPTIONS',
});

const createExpenseValidation = [
  body('profileId').isUUID().withMessage('profileId debe ser un UUID válido'),
  body('fecha').notEmpty().withMessage('fecha es requerido'),
  body('subtotal').isFloat({ min: 0 }).withMessage('subtotal debe ser >= 0'),
  body('iva')
    .isFloat({ min: 0 })
    .withMessage('iva (porcentaje) es requerido y debe ser un número >= 0'),
  body('concepto').optional().isString(),
  body('categoria').optional().isString(),
];

const updateExpenseValidation = [
  param('id').isUUID().withMessage('id debe ser un UUID válido'),
  body('fecha').optional().notEmpty().withMessage('fecha no puede estar vacía'),
  body('subtotal').optional().isFloat({ min: 0 }).withMessage('subtotal debe ser >= 0'),
  body('iva')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('iva (porcentaje) debe ser un número >= 0'),
  body('concepto').optional().isString(),
  body('categoria').optional().isString(),
];

const idParam = [param('id').isUUID().withMessage('id debe ser un UUID válido')];

const metricsValidation = [
  query('profileId').optional().isUUID().withMessage('profileId debe ser un UUID válido'),
  query('mes')
    .notEmpty()
    .withMessage('mes es requerido')
    .isInt({ min: 1, max: 12 })
    .withMessage('El mes debe ser un número entero entre 1 y 12'),
  query('año')
    .notEmpty()
    .withMessage('año es requerido')
    .isInt({ min: 2000, max: 2100 })
    .withMessage('El año debe ser un número entero válido (ej.2026)'),
];

const diotValidation = [
  query('profileId').isUUID().withMessage('profileId debe ser un UUID válido'),
  query('mes')
    .notEmpty()
    .withMessage('mes es requerido')
    .isInt({ min: 1, max: 12 })
    .withMessage('El mes debe ser un número entero entre 1 y 12'),
  query('año')
    .notEmpty()
    .withMessage('año es requerido')
    .isInt({ min: 2000, max: 2100 })
    .withMessage('El año debe ser un número entero válido (ej. 2026)'),
];

const diotBatchBodyValidation = [
  body('profileId').isUUID().withMessage('profileId debe ser un UUID válido'),
  body('mes')
    .notEmpty()
    .withMessage('mes es requerido')
    .isInt({ min: 1, max: 12 })
    .withMessage('El mes debe ser un número entero entre 1 y 12'),
  body('año')
    .notEmpty()
    .withMessage('año es requerido')
    .isInt({ min: 2000, max: 2100 })
    .withMessage('El año debe ser un número entero válido'),
  body('ajustes').isArray().withMessage('ajustes debe ser un arreglo'),
  body('ajustes.*.rfc').isString().trim().notEmpty().withMessage('rfc es requerido'),
  body('ajustes.*.tipo_tercero').isIn(['04', '05', '15']).withMessage('tipo_tercero inválido'),
  body('ajustes.*.tipo_operacion').isString().notEmpty().withMessage('tipo_operacion es requerido'),
  body('ajustes.*.region')
    .optional({ values: 'null' })
    .isIn(['norte', 'sur', 'nacional'])
    .withMessage('region inválida'),
  body('ajustes.*.iva_no_acreditable_porcentaje')
    .isFloat({ min: 0, max: 100 })
    .withMessage('iva_no_acreditable_porcentaje debe estar entre 0 y 100'),
  body('ajustes.*.manifiesto').isIn(['01', '02']).withMessage('manifiesto inválido'),
];

/** @deprecated Use GET /api/metrics — mantiene formato legacy con headers Deprecation */
router.get('/metrics', metricsValidation, validateRequest, getMetrics);
router.get('/diot', diotValidation, validateRequest, getExpenseDiot);
router.get('/diot/batch', diotValidation, validateRequest, getExpenseDiotBatch);
router.post('/diot/batch', diotBatchBodyValidation, validateRequest, postExpenseDiotBatch);
router.get('/', getExpenses);
router.post('/', createExpenseValidation, validateRequest, validateExpenseLimit, createExpense);
router.post('/upload', xmlUploadLimiter, validateExpenseLimit, uploadExpense);
router.get('/:id', idParam, validateRequest, getExpenseById);
router.put('/:id', updateExpenseValidation, validateRequest, updateExpense);
router.delete('/:id', idParam, validateRequest, deleteExpense);

export default router;
