const express = require('express');
const mongoose = require('mongoose');
const Cart = require('./Cart');

const router = express.Router();

const getProductModel = () => mongoose.model('Product');


router.post('/', async (req, res) => {
  try {
    const { userName, productId, quantity } = req.body;

    
    if (!userName || !userName.trim()) {
      return res.status(400).json({ message: 'userName is required' });
    }
    if (!productId) {
      return res.status(400).json({ message: 'productId is required' });
    }
    if (quantity === undefined || quantity === null) {
      return res.status(400).json({ message: 'quantity is required' });
    }

    if (typeof quantity !== 'number' || Number.isNaN(quantity) || quantity <= 0) {
      return res.status(400).json({ message: 'Quantity must be greater than zero' });
    }

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({ message: 'Invalid productId format' });
    }

    const Product = getProductModel();
    const product = await Product.findById(productId);

    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }

    if (product.stock === 0) {
      return res.status(400).json({ message: 'Product is out of stock' });
    }
    const existingCartItem = await Cart.findOne({
      userName: userName.trim(),
      productId,
    });

    const totalRequestedQty = existingCartItem
      ? existingCartItem.quantity + quantity
      : quantity;

    if (totalRequestedQty > product.stock) {
      return res.status(400).json({
        message: `Requested quantity (${totalRequestedQty}) exceeds available stock (${product.stock})`,
      });
    }

    if (existingCartItem) {
      existingCartItem.quantity = totalRequestedQty;
      await existingCartItem.save();
      return res.status(200).json(existingCartItem);
    }

    const cartItem = await Cart.create({
      userName: userName.trim(),
      productId,
      quantity,
    });

    res.status(201).json(cartItem);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get('/:userName', async (req, res) => {
  try {
    const { userName } = req.params;

    if (!userName || !userName.trim()) {
      return res.status(400).json({ message: 'userName parameter is required' });
    }

    const cartItems = await Cart.find({ userName: userName.trim() }).populate('productId');

    res.status(200).json(cartItems);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { quantity } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid cart item ID' });
    }

    if (quantity === undefined || quantity === null) {
      return res.status(400).json({ message: 'quantity is required' });
    }
    if (typeof quantity !== 'number' || Number.isNaN(quantity) || quantity <= 0) {
      return res.status(400).json({ message: 'Quantity must be greater than zero' });
    }

    const cartItem = await Cart.findById(id);
    if (!cartItem) {
      return res.status(404).json({ message: 'Cart item not found' });
    }

    const Product = getProductModel();
    const product = await Product.findById(cartItem.productId);

    if (!product) {
      return res.status(404).json({ message: 'Associated product no longer exists' });
    }

    if (product.stock === 0) {
      return res.status(400).json({ message: 'Product is out of stock' });
    }

    if (quantity > product.stock) {
      return res.status(400).json({
        message: `Requested quantity (${quantity}) exceeds available stock (${product.stock})`,
      });
    }

    cartItem.quantity = quantity;
    await cartItem.save();

    res.status(200).json(cartItem);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid cart item ID' });
    }

    const deletedItem = await Cart.findByIdAndDelete(id);

    if (!deletedItem) {
      return res.status(404).json({ message: 'Cart item not found' });
    }

    res.status(200).json({ message: 'Item removed from cart successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;