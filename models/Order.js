const express = require('express');
const mongoose = require('mongoose');

const router = express.Router();
const orderProductSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema({
  userName: {
    type: String,
    required: true,
    trim: true,
  },
  products: {
    type: [orderProductSchema],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'Order must contain at least one product',
    },
  },
  totalAmount: {
    type: Number,
    required: true,
    min: 0,
  },
  orderStatus: {
    type: String,
    enum: ['Pending', 'Processing', 'Shipped', 'Delivered'],
    default: 'Pending',
  },
  orderDate: {
    type: Date,
    default: Date.now,
  },
});

const Order = mongoose.model('Order', orderSchema);
const getProductModel = () => mongoose.model('Product');
const VALID_STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered'];
router.post('/', async (req, res) => {
  const { userName, products } = req.body;

  if (!userName || typeof userName !== 'string' || !userName.trim()) {
    return res.status(400).json({ message: 'userName is required' });
  }
  if (!Array.isArray(products) || products.length === 0) {
    return res.status(400).json({ message: 'products must be a non-empty array' });
  }
  const mergedMap = new Map();
  for (const item of products) {
    if (!item || !item.productId) {
      return res.status(400).json({ message: 'Each product item must include productId' });
    }
    if (!mongoose.Types.ObjectId.isValid(item.productId)) {
      return res.status(400).json({ message: `Invalid productId: ${item.productId}` });
    }
    if (typeof item.quantity !== 'number' || Number.isNaN(item.quantity) || item.quantity <= 0) {
      return res.status(400).json({ message: 'Product quantity must be greater than zero' });
    }

    const key = String(item.productId);
    mergedMap.set(key, (mergedMap.get(key) || 0) + item.quantity);
  }

  const Product = getProductModel();
  const normalizedItems = Array.from(mergedMap.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));

  const executeOrderPlacement = async (session = null) => {
    const orderProducts = [];
    let calculatedTotal = 0;
    const deductedItems = [];

    try {
      for (const item of normalizedItems) {
        const query = Product.findById(item.productId);
        if (session) query.session(session);
        const product = await query;

        if (!product) {
          const err = new Error(`Product not found: ${item.productId}`);
          err.statusCode = 404;
          throw err;
        }
        if (product.stock === 0) {
          const err = new Error(`Product "${product.productName}" is out of stock`);
          err.statusCode = 400;
          throw err;
        }
        if (item.quantity > product.stock) {
          const err = new Error(
            `Insufficient stock for "${product.productName}". Requested: ${item.quantity}, Available: ${product.stock}`
          );
          err.statusCode = 400;
          throw err;
        }

        const updatedProduct = await Product.findOneAndUpdate(
          { _id: product._id, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true, ...(session && { session }) }
        );

        if (!updatedProduct) {
          const err = new Error(`Insufficient stock for "${product.productName}"`);
          err.statusCode = 400;
          throw err;
        }

        deductedItems.push({ productId: product._id, quantity: item.quantity });
        orderProducts.push({
          productId: product._id,
          quantity: item.quantity,
          price: product.price,
        });
        calculatedTotal += product.price * item.quantity;
      }

      const orderDoc = {
        userName: userName.trim(),
        products: orderProducts,
        totalAmount: calculatedTotal,
        orderStatus: 'Pending',
      };

      if (session) {
        const [createdOrder] = await Order.create([orderDoc], { session });
        return createdOrder;
      }

      return await Order.create(orderDoc);
    } catch (err) {
      if (!session && deductedItems.length > 0) {
        for (const deducted of deductedItems) {
          await Product.findByIdAndUpdate(deducted.productId, {
            $inc: { stock: deducted.quantity },
          });
        }
      }
      throw err;
    }
  };

  let session = null;
  try {
    session = await mongoose.startSession();
    let createdOrder;

    await session.withTransaction(async () => {
      createdOrder = await executeOrderPlacement(session);
    });

    await session.endSession();
    return res.status(201).json(createdOrder);
  } catch (err) {
    if (session) {
      await session.endSession();
    }

    const isStandaloneError =
      err.code === 20 ||
      (err.message && err.message.includes('Transaction numbers are only allowed on a replica set'));

    if (isStandaloneError) {
      try {
        const createdOrder = await executeOrderPlacement(null);
        return res.status(201).json(createdOrder);
      } catch (fallbackErr) {
        return res
          .status(fallbackErr.statusCode || 500)
          .json({ message: fallbackErr.message });
      }
    }

    return res.status(err.statusCode || 500).json({ message: err.message });
  }
});
router.get('/', async (req, res) => {
  try {
    const orders = await Order.find()
      .populate('products.productId')
      .sort({ orderDate: -1 });
    res.status(200).json(orders);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});
