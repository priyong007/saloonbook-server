import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import { MongoClient, ObjectId } from 'mongodb';
import Stripe from 'stripe';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const app = express();
const port = process.env.PORT || 5000;



//midlewear
app.use(express.json());
app.use(cors());


const client = new MongoClient(`mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.vmdfl6j.mongodb.net/`);

const myLogger = (req, res, next) => {
  console.log('now hitting api', req.url, req.headers)
  next();
}


export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

const mongoClient = await connectToMongoDB();
const database = mongoClient.db('salonbookDb');
const users = database.collection('user');
const sessions = database.collection('session');
const services = database.collection('services');
const appointments = database.collection('appointments')
const payments = database.collection('payments')

app.get('/', (req, res) => {
  res.send('Hello saloon server World!')
})

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    res.status(401).send({ message: 'Unauthorized' });
    return;
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    res.status(401).send({ message: 'Unauthorized' });
    return;
  }

  const query = { token };
  const session = await sessions.findOne(query);
  if (!session) {
    res.status(401).send({ message: 'Unauthorized' });
    return;
  }

  const userId = session.userId;

  const userQuery = { _id: new ObjectId(userId) };
  const user = await users.findOne(userQuery);
  if (!user) {
    res.status(401).send({ message: 'Unauthorized' });
    return;
  }

  req.user = user;
  next();
}


// user related
app.get('/users', async (req, res) => {
  const cursor = users.find({});
  const result = await cursor.toArray();
  res.send(result);
})

app.get('/users/:userId', async (req, res) => {
  const id = req.params.id;
  const query = { _id: new ObjectId(id) };
  const result = await users.findOne(query, { userId });
  res.send(result);
})


app.patch('/users/:id/role', async (req, res) => {
  try {
    const id = req.params.id;
    const { role } = req.body;

    // Validate role
    if (!['admin', 'customer'].includes(role)) {
      return res.status(400).send({
        success: false,
        message: 'Invalid user role',
      });
    }

    // Validate MongoDB ID
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: 'Invalid user ID',
      });
    }

    const query = {
      _id: new ObjectId(id),
    };

    const updatedDoc = {
      $set: {
        role: role,
      },
    };

    const result = await users.updateOne(query, updatedDoc);

    if (result.matchedCount === 0) {
      return res.status(404).send({
        success: false,
        message: 'User not found',
      });
    }

    res.send({
      success: true,
      message: 'User role updated successfully',
      modifiedCount: result.modifiedCount,
    });

  } catch (error) {
    console.error('Role update error:', error);

    res.status(500).send({
      success: false,
      message: 'Internal server error',
    });
  }
});

// services related api


app.get('/services', async (req, res) => {
  const query = {};

  // Search by name
  if (req.query.name) {
    query.name = {
      $regex: req.query.name,
      $options: 'i'
    };
  }

  // Category filter
  if (req.query.category) {
    query.category = {
      $regex: `^${req.query.category}$`,
      $options: 'i'
    };
  }

  // Price filter
  if (req.query.price === 'under-500') {
    query.price = { $lt: 500 };
  }
  else if (req.query.price === '500-1000') {
    query.price = { $gte: 500, $lte: 1000 };
  }
  else if (req.query.price === '1000-2000') {
    query.price = { $gte: 1000, $lte: 2000 };
  }
  else if (req.query.price === 'over-2000') {
    query.price = { $gt: 2000 };
  }

  // Duration filter
  if (req.query.duration === 'under-30') {
    query.duration = { $lt: 30 };
  }
  else if (req.query.duration === '30-60') {
    query.duration = { $gte: 30, $lte: 60 };
  }
  else if (req.query.duration === '60-90') {
    query.duration = { $gte: 60, $lte: 90 };
  }
  else if (req.query.duration === 'over-90') {
    query.duration = { $gt: 90 };
  }

  // Sort
  const sortOptions = {
    newest: { createdAt: -1 },
    'price-asc': { price: 1 },
    'price-desc': { price: -1 },
    'duration-asc': { duration: 1 },
    'duration-desc': { duration: -1 }
  };

  const sort = sortOptions[req.query.sort] || sortOptions.newest;

  const result = await services
    .find(query)
    .sort(sort)
    .toArray();

  res.send(result);
});



app.get("/services/:id", async (req, res) => {
  try {
    const { id } = req.params;

    // Validate MongoDB ObjectId
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid service ID",
      });
    }

    const service = await services.findOne({
      _id: new ObjectId(id),
    });

    if (!service) {
      return res.status(404).send({
        message: "Service not found",
      });
    }

    res.send(service);

  } catch (error) {
    console.error("Get service error:", error);

    res.status(500).send({
      message: "Internal server error",
    });
  }
});



app.delete('/services/:id', async (req, res) => {
  const id = req.params.id;
  const query = { _id: new ObjectId(id) };
  const result = await services.deleteOne(query);
  res.send(result);
})


// appointments related api



app.get('/my-appointments', myLogger, verifyToken, async (req, res) => {
  console.log("My appointments API called!");
  try {
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).send({
        success: false,
        message: "User ID is required"
      });
    }

    const query = {
      userId: userId
    };

    const result = await appointments
      .find(query)
      .toArray();

    res.send({
      success: true,
      result
    });

  } catch (error) {
    console.error(error);

    res.status(500).send({
      success: false,
      message: "Failed to fetch appointments"
    });
  }
});






app.post('/appointments', async (req, res) => {
  try {
    const appointmentData = {
      ...req.body,
      status: "pending",
      appointmentStatus: "pending",
      paymentStatus: "unpaid",
      createdAt: new Date(),
    };

    const result = await appointments.insertOne(appointmentData);

    res.status(201).send({
      success: true,
      message: "Appointment booked successfully",
      insertedId: result.insertedId,
    });

  } catch (error) {
    console.error("Appointment booking error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to book appointment",
    });
  }
});




app.get('/appointments/count', async (req, res) => {
  try {
    const query = {};

    if (req.query.git) {
      query.userId = req.query.userId;
    }

    const result = await appointments.countDocuments(query);

    res.send({ count: result });

  } catch (error) {
    console.error(error);
    res.status(500).send({
      success: false,
      message: "Failed to count appointments",
    });
  }
});



// Cancel appointment


app.patch('/appointments/:id/cancel', async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid appointment ID",
      });
    }

    const result = await appointments.updateOne(
      {
        _id: new ObjectId(id),
        $or: [
          { status: "pending" },
          { appointmentStatus: "pending" },
          {
            status: { $exists: false },
            appointmentStatus: { $exists: false },
          },
        ],
      },
      {
        $set: {
          status: "cancelled",
          appointmentStatus: "cancelled",
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Appointment not found or cannot be cancelled",
      });
    }

    res.send({
      success: true,
      message: "Appointment cancelled successfully",
    });

  } catch (error) {
    console.error("Cancel appointment error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to cancel appointment",
    });
  }
});


// appointment approve


app.patch('/appointments/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid appointment ID",
      });
    }

    const result = await appointments.updateOne(
      {
        _id: new ObjectId(id),
        appointmentStatus: "pending",
      },
      {
        $set: {
          status: "confirmed",
          appointmentStatus: "confirmed",
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Pending appointment not found",
      });
    }

    res.send({
      success: true,
      message: "Appointment approved successfully",
    });

  } catch (error) {
    console.error(error);

    res.status(500).send({
      success: false,
      message: "Failed to approve appointment",
    });
  }
});

//payment related api


app.post('/payments/checkout-varify', async (req, res) => {
  try {
    const { sessionId } = req.body;

    // 1. Validate session ID
    if (!sessionId) {
      return res.status(400).send({
        success: false,
        message: 'Session ID is required',
      });
    }

    // 2. Retrieve session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
console.log(session, 'session')
    const {
      status,
      payment_status,
      customer_email,
      metadata,
      payment_intent,
    } = session;

    // 3. Check payment status
    if (status !== 'complete' || payment_status !== 'paid') {
      return res.status(400).send({
        success: false,
        message: 'Payment verification failed',
      });
    }

    // 4. Validate metadata
    if (!metadata?.userId || !metadata?.appointmentId) {
      return res.status(400).send({
        success: false,
        message: 'Invalid payment metadata',
      });
    }

    if (
      !ObjectId.isValid(metadata.userId) ||
      !ObjectId.isValid(metadata.appointmentId)
    ) {
      return res.status(400).send({
        success: false,
        message: 'Invalid user or appointment ID',
      });
    }

    // 5. Check duplicate payment
    const existingPayment = await payments.findOne({ sessionId });

    // if (existingPayment) {
    //   return res.send({
    //     success: true,
    //     message: 'Payment already verified',
    //     payment: existingPayment,
    //   });
    // }


    if (existingPayment) {
  const appointment = await appointments.findOne({
    _id: new ObjectId(metadata.appointmentId),
    userId: metadata.userId,
  });

  return res.send({
    success: true,
    message: 'Payment already verified',
    payment: existingPayment,

    appointment: appointment
      ? {
          serviceName: appointment.serviceName,
          userName: appointment.userName,
          appointmentDate: appointment.appointmentDate,
          appointmentTime: appointment.appointmentTime,
        }
      : null,
  });
}


    // 6. Find appointment
    const appointment = await appointments.findOne({
      _id: new ObjectId(metadata.appointmentId),
      userId: metadata.userId,
    });

    if (!appointment) {
      return res.status(404).send({
        success: false,
        message: 'Appointment not found',
      });
    }


    // 7 Check appointment eligibility
    if (
      appointment.appointmentStatus !== 'confirmed' ||
      appointment.paymentStatus !== 'unpaid'
    ) {
      return res.status(400).send({
        success: false,
        message: 'Appointment is not eligible for payment',
      });
    }

    // 8. Save payment information
    const payment = {
      sessionId,
      status,
      paymentStatus: payment_status,
      customerEmail: customer_email,
      userId: metadata.userId,
      appointmentId: metadata.appointmentId,
      paymentIntent: payment_intent,
      paymentDate: new Date(),
    };

    const result = await payments.insertOne(payment);

    // 9. Update appointment payment status
    await appointments.updateOne(
      {
        _id: new ObjectId(metadata.appointmentId),
        userId: metadata.userId,
        appointmentStatus: 'confirmed',
        paymentStatus: 'unpaid',
      },
      {
        $set: {
          paymentStatus: 'paid',
          paymentId: result.insertedId,
          updatedAt: new Date(),
        },
      }
    );

   return res.send({
  success: true,
  message: 'Payment verified successfully',
  paymentId: result.insertedId,

  appointment: {
    serviceName: appointment.serviceName,
    userName: appointment.userName,
    appointmentDate: appointment.appointmentDate,
    appointmentTime: appointment.appointmentTime,
  },
});

  } catch (error) {
    console.error('Payment verification error:', error);

    res.status(500).send({
      success: false,
      message: 'Payment verification failed',
    });
  }
});

// admin retaled api


app.get('/admin/appointments', myLogger, verifyToken, async (req, res) => {
  try {
    // Check admin role
    if (req.user.role !== 'admin') {
      return res.status(403).send({
        success: false,
        message: "Admin access required"
      });
    }

    // Get all appointments
    const result = await appointments
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    console.log("Admin appointments:", result);

    return res.send({
      success: true,
      result
    });

  } catch (error) {
    console.error("Admin appointments error:", error);

    return res.status(500).send({
      success: false,
      message: "Failed to fetch appointments"
    });
  }
});

// stripe checkout appointment

app.post('/payments/create-checkout-session', verifyToken, async (req, res) => {
  try {
    const { appointmentId } = req.body;

    // 1. Validate appointment ID
    if (!ObjectId.isValid(appointmentId)) {
      return res.status(400).send({
        success: false,
        message: 'Invalid appointment ID',
      });
    }

    // 2. Get logged-in user from verified token
    const userId = req.user._id.toString();

    // 3. Find appointment belonging to this user
    const appointment = await appointments.findOne({
      _id: new ObjectId(appointmentId),
      userId: userId,
    });

    if (!appointment) {
      return res.status(404).send({
        success: false,
        message: 'Appointment not found',
      });
    }

    // 4. Check appointment status
    if (
      appointment.appointmentStatus !== 'confirmed' ||
      appointment.paymentStatus !== 'unpaid'
    ) {
      return res.status(400).send({
        success: false,
        message: 'Appointment is not eligible for payment',
      });
    }

    // 5. Validate price
    const price = Number(appointment.price);

    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).send({
        success: false,
        message: 'Invalid appointment price',
      });
    }

    // 6. Create Stripe Checkout Session
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],

      line_items: [
        {
          price_data: {
            currency: 'bdt',
            product_data: {
              name: appointment.serviceName,
            },
            unit_amount: Math.round(price * 100),
          },
          quantity: 1,
        },
      ],

      mode: 'payment',

      // IMPORTANT: Save appointment information in Stripe
      metadata: {
        appointmentId: appointment._id.toString(),
        userId: userId,
      },

      success_url:
         `${process.env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}&appointmentId=${appointment._id}`,

      cancel_url:
        `${process.env.CLIENT_URL}/payment?appointmentId=${appointmentId}`,
    });

    // 7. Send Stripe checkout URL
    return res.send({
      success: true,
      url: session.url,
      sessionId: session.id,
    });

  } catch (error) {
    console.error('Create checkout session error:', error);

    return res.status(500).send({
      success: false,
      message: 'Failed to create checkout session',
    });
  }
});


// profile update api

app.patch("/users/profile", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { name, phone, image } = req.body;

    const updateData = {};

    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;
    if (image !== undefined) updateData.image = image;

    if (Object.keys(updateData).length === 0) {
      return res.status(400).send({
        success: false,
        message: "No profile information provided",
      });
    }

    const result = await usersCollection.updateOne(
      { _id: new ObjectId(userId) },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "User not found",
      });
    }

    res.send({
      success: true,
      message: "Profile updated successfully",
    });
  } catch (error) {
    res.status(500).send({
      success: false,
      message: "Failed to update profile",
    });
  }
});


app.listen(port, () => {
  console.log(`Server is running on port ${port}`)
})

export default app;