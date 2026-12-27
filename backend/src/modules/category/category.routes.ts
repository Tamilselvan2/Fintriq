import { Router } from 'express';
import { CategoryController } from './category.controller';
import { authenticate } from '../../middlewares/authMiddleware';
import { authorize } from '../../middlewares/roleMiddleware';
import { validateRequest } from '../../middlewares/validateRequest';
import { createCategorySchema } from './category.validation';

const router = Router();
const controller = new CategoryController();

router.use(authenticate);

router.get('/', controller.list);
router.post('/', authorize(['ADMIN', 'ACCOUNTANT']), validateRequest(createCategorySchema), controller.create);
router.delete('/:id', authorize(['ADMIN']), controller.delete);

export default router;
