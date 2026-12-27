import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import "./App.css";

const statuses = [
  "new",
  "contacted",
  "quotation_sent",
  "follow_up",
  "confirmed",
  "lost"
];

const emptyForm = {
  customer_name: "",
  email: "",
  phone: "",
  destination: "",
  travel_date: "",
  quoted_amount: 0,
  next_followup: "",
  status: "new",
  notes: ""
};

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const [agencyId, setAgencyId] = useState(null);
  const [leads, setLeads] = useState([]);
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState("login");
  const [authMessage, setAuthMessage] = useState("");
  const [authMessageType, setAuthMessageType] = useState("");

  const [form, setForm] = useState(emptyForm);

  // --------------------------------------------------
  // AUTH SESSION
  // --------------------------------------------------

  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (mounted) {
        setSession(newSession);
        setAuthReady(true);
      }
    });

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;

      if (error) {
        console.error("Session error:", error.message);
      }

      setSession(data?.session ?? null);
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // --------------------------------------------------
  // LOAD PROFILE AFTER LOGIN
  // --------------------------------------------------

  useEffect(() => {
    if (!authReady) return;

    if (!session) {
      setAgencyId(null);
      setLeads([]);
      setLoading(false);
      return;
    }

    loadProfile(session);
  }, [session, authReady]);

  // --------------------------------------------------
  // LOAD PROFILE AND CREATE AGENCY IF NECESSARY
  // --------------------------------------------------

  async function loadProfile(currentSession) {
    setLoading(true);

    const user = currentSession.user;

    try {
      let { data: profile, error } = await supabase
        .from("profiles")
        .select("agency_id")
        .eq("id", user.id)
        .maybeSingle();

      if (error) {
        throw error;
      }

      // If no profile exists, create the agency.
      // This handles users who confirmed their email
      // before logging in for the first time.

      if (!profile || !profile.agency_id) {
        const agencyName = user.user_metadata?.agency_name;
        const fullName = user.user_metadata?.full_name;

        if (!agencyName || !fullName) {
          throw new Error(
            "Agency information is missing. Please contact support."
          );
        }

        const { error: agencyError } = await supabase.rpc(
          "create_agency",
          {
            agency_name: agencyName,
            owner_name: fullName
          }
        );

        if (agencyError) {
          throw agencyError;
        }

        // Fetch the newly created profile.

        const result = await supabase
          .from("profiles")
          .select("agency_id")
          .eq("id", user.id)
          .single();

        if (result.error) {
          throw result.error;
        }

        profile = result.data;
      }

      if (!profile?.agency_id) {
        throw new Error("No agency is linked to your account.");
      }

      setAgencyId(profile.agency_id);

      await loadLeads();
    } catch (error) {
      console.error("Profile loading error:", error);

      alert(
        error.message ||
        "Could not load your agency profile."
      );
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------------------------
  // LOAD LEADS
  // --------------------------------------------------

  async function loadLeads() {
    const { data, error } = await supabase
      .from("leads")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      alert(error.message);
      return;
    }

    setLeads(data || []);
  }

  // --------------------------------------------------
  // LOGIN
  // --------------------------------------------------

  async function login(e) {
    e.preventDefault();

    setAuthLoading(true);
    setAuthMessage("");
    setAuthMessageType("");

    const email = e.target.email.value.trim();
    const password = e.target.password.value;

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password
      });

      if (error) {
        throw error;
      }
    } catch (error) {
      setAuthMessage(error.message);
      setAuthMessageType("error");
    } finally {
      setAuthLoading(false);
    }
  }

  // --------------------------------------------------
  // SIGN UP
  // --------------------------------------------------

  async function signup(e) {
    e.preventDefault();

    setAuthLoading(true);
    setAuthMessage("");
    setAuthMessageType("");

    const agencyName = e.target.agencyName.value.trim();
    const fullName = e.target.fullName.value.trim();
    const email = e.target.email.value.trim();
    const password = e.target.password.value;

    if (password.length < 8) {
      setAuthMessage("Password must be at least 8 characters.");
      setAuthMessageType("error");
      setAuthLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            agency_name: agencyName,
            full_name: fullName
          }
        }
      });

      if (error) {
        throw error;
      }

      if (!data.session) {
        setAuthMessage(
          "Your account has been created! Please check your email and click the confirmation link. After confirming, return here and log in."
        );

        setAuthMessageType("success");
      } else {
        setAuthMessage(
          "Your account was created successfully!"
        );

        setAuthMessageType("success");

        // The authentication listener will update the session.
        // loadProfile() will then create the agency.
      }
    } catch (error) {
      setAuthMessage(error.message);
      setAuthMessageType("error");
    } finally {
      setAuthLoading(false);
    }
  }

  // --------------------------------------------------
  // ADD LEAD
  // --------------------------------------------------

  async function addLead(e) {
    e.preventDefault();

    if (!agencyId) {
      alert("Agency information is not available.");
      return;
    }

    const { error } = await supabase
      .from("leads")
      .insert({
        ...form,
        agency_id: agencyId,
        quoted_amount: Number(form.quoted_amount) || 0,
        travel_date: form.travel_date || null,
        next_followup: form.next_followup || null
      });

    if (error) {
      alert(error.message);
      return;
    }

    setForm(emptyForm);

    await loadLeads();
  }

  // --------------------------------------------------
  // UPDATE LEAD STATUS
  // --------------------------------------------------

  async function updateStatus(id, status) {
    const { error } = await supabase
      .from("leads")
      .update({ status })
      .eq("id", id);

    if (error) {
      alert(error.message);
      return;
    }

    await loadLeads();
  }

  // --------------------------------------------------
  // LOGOUT
  // --------------------------------------------------

  async function logout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      alert(error.message);
      return;
    }

    setAgencyId(null);
    setLeads([]);
    setSearch("");
    setForm(emptyForm);
  }

  // --------------------------------------------------
  // AUTHENTICATION UI
  // --------------------------------------------------

  if (!authReady) {
    return (
      <main className="loading-screen">
        <div className="loading-spinner"></div>
        <p>Loading TrekLead...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="login-page">
        <div className="login-card">

          <div className="login-brand">
            <div className="brand-icon">T</div>
            <h1>TrekLead</h1>
            <p>Manage your trekking inquiries.</p>
          </div>

          <div className="auth-tabs">
            <button
              type="button"
              className={activeTab === "login" ? "active" : ""}
              onClick={() => {
                setActiveTab("login");
                setAuthMessage("");
                setAuthMessageType("");
              }}
            >
              Login
            </button>

            <button
              type="button"
              className={activeTab === "signup" ? "active" : ""}
              onClick={() => {
                setActiveTab("signup");
                setAuthMessage("");
                setAuthMessageType("");
              }}
            >
              Sign Up
            </button>
          </div>

          <div className="auth-heading">
            <h2>
              {activeTab === "login"
                ? "Welcome back"
                : "Create your agency account"}
            </h2>

            <p>
              {activeTab === "login"
                ? "Login to manage your trekking inquiries."
                : "Register your trekking agency to get started."}
            </p>
          </div>

          <form
            className="auth-form"
            onSubmit={activeTab === "login" ? login : signup}
          >

            {activeTab === "signup" && (
              <>
                <div className="form-group">
                  <label>Agency Name</label>
                  <input
                    name="agencyName"
                    type="text"
                    placeholder="Enter your agency name"
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Full Name</label>
                  <input
                    name="fullName"
                    type="text"
                    placeholder="Enter your full name"
                    required
                  />
                </div>
              </>
            )}

            <div className="form-group">
              <label>Email Address</label>
              <input
                name="email"
                type="email"
                placeholder="Enter your email"
                autoComplete="email"
                required
              />
            </div>

            <div className="form-group">
              <label>Password</label>
              <input
                name="password"
                type="password"
                placeholder="Enter your password"
                autoComplete={
                  activeTab === "login"
                    ? "current-password"
                    : "new-password"
                }
                minLength={activeTab === "signup" ? 8 : undefined}
                required
              />

              {activeTab === "signup" && (
                <small>Minimum 8 characters.</small>
              )}
            </div>

            <button
              className="auth-submit"
              type="submit"
              disabled={authLoading}
            >
              {authLoading
                ? "Please wait..."
                : activeTab === "login"
                  ? "Login to Dashboard"
                  : "Create Agency Account"}
            </button>
          </form>

          {authMessage && (
            <div className={`auth-message ${authMessageType}`}>
              {authMessage}
            </div>
          )}

          <div className="auth-switch">
            {activeTab === "login"
              ? "Don't have an account?"
              : "Already have an account?"}

            <button
              type="button"
              onClick={() => {
                setActiveTab(
                  activeTab === "login" ? "signup" : "login"
                );

                setAuthMessage("");
                setAuthMessageType("");
              }}
            >
              {activeTab === "login" ? "Sign Up" : "Login"}
            </button>
          </div>

          <div className="login-footer">
            © {new Date().getFullYear()} TrekLead. All rights reserved.
          </div>

        </div>
      </main>
    );
  }

  // --------------------------------------------------
  // DASHBOARD LOADING
  // --------------------------------------------------

  if (loading) {
    return (
      <main className="loading-screen">
        <div className="loading-spinner"></div>
        <p>Loading your dashboard...</p>
      </main>
    );
  }

  // --------------------------------------------------
  // DASHBOARD CALCULATIONS
  // --------------------------------------------------

  const filtered = leads.filter((lead) =>
    [
      lead.customer_name,
      lead.destination,
      lead.email,
      lead.phone
    ].some((value) =>
      value?.toLowerCase().includes(search.toLowerCase())
    )
  );

  const today = new Date().toLocaleDateString("en-CA");

  const confirmed = leads.filter(
    (lead) => lead.status === "confirmed"
  );

  const due = leads.filter(
    (lead) =>
      lead.next_followup &&
      lead.next_followup <= today &&
      !["confirmed", "lost"].includes(lead.status)
  );

  const revenue = confirmed.reduce(
    (sum, lead) => sum + Number(lead.quoted_amount || 0),
    0
  );

  // --------------------------------------------------
  // DASHBOARD UI
  // --------------------------------------------------

  return (
    <main className="container">

      <header className="dashboard-header">
        <div className="dashboard-brand">
          <div className="brand-icon">T</div>

          <div>
            <h1>TrekLead</h1>
            <p>Inquiry and booking manager</p>
          </div>
        </div>

        <button className="logout-button" onClick={logout}>
          Logout
        </button>
      </header>

      {/* STATISTICS */}

      <section className="stats">

        <article className="stat-card">
          <div className="stat-icon blue">📋</div>
          <span>Total inquiries</span>
          <h2>{leads.length}</h2>
        </article>

        <article className="stat-card">
          <div className="stat-icon green">✓</div>
          <span>Confirmed bookings</span>
          <h2>{confirmed.length}</h2>
        </article>

        <article className="stat-card">
          <div className="stat-icon orange">⏰</div>
          <span>Follow-ups due</span>
          <h2>{due.length}</h2>
        </article>

        <article className="stat-card">
          <div className="stat-icon purple">₹</div>
          <span>Quoted value of bookings</span>
          <h2>Rs. {revenue.toLocaleString()}</h2>
        </article>

      </section>

      {/* ADD INQUIRY */}

      <section className="panel">

        <div className="panel-heading">
          <div>
            <h2>Add New Inquiry</h2>
            <p>Record a new trekking customer inquiry.</p>
          </div>
        </div>

        <form className="lead-form" onSubmit={addLead}>

          <div className="form-group">
            <label>Customer Name *</label>
            <input
              placeholder="Customer name"
              required
              value={form.customer_name}
              onChange={(e) =>
                setForm({
                  ...form,
                  customer_name: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Email</label>
            <input
              placeholder="Customer email"
              type="email"
              value={form.email}
              onChange={(e) =>
                setForm({
                  ...form,
                  email: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Phone</label>
            <input
              placeholder="Phone number"
              value={form.phone}
              onChange={(e) =>
                setForm({
                  ...form,
                  phone: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Destination</label>
            <input
              placeholder="e.g. Everest Base Camp"
              value={form.destination}
              onChange={(e) =>
                setForm({
                  ...form,
                  destination: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Travel Date</label>
            <input
              type="date"
              value={form.travel_date}
              onChange={(e) =>
                setForm({
                  ...form,
                  travel_date: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Next Follow-up</label>
            <input
              type="date"
              value={form.next_followup}
              onChange={(e) =>
                setForm({
                  ...form,
                  next_followup: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Quotation Amount (NPR)</label>
            <input
              type="number"
              placeholder="Amount in NPR"
              min="0"
              value={form.quoted_amount}
              onChange={(e) =>
                setForm({
                  ...form,
                  quoted_amount: e.target.value
                })
              }
            />
          </div>

          <div className="form-group">
            <label>Status</label>
            <select
              value={form.status}
              onChange={(e) =>
                setForm({
                  ...form,
                  status: e.target.value
                })
              }
            >
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {status.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group full-width">
            <label>Notes</label>
            <textarea
              placeholder="Additional customer information..."
              value={form.notes}
              onChange={(e) =>
                setForm({
                  ...form,
                  notes: e.target.value
                })
              }
            />
          </div>

          <div className="full-width">
            <button className="primary-button" type="submit">
              + Save Inquiry
            </button>
          </div>

        </form>
      </section>

      {/* CUSTOMER INQUIRIES */}

      <section className="panel">

        <div className="panel-heading">
          <div>
            <h2>Customer Inquiries</h2>
            <p>Manage and track your trekking customers.</p>
          </div>

          <span className="lead-count">
            {leads.length} inquiries
          </span>
        </div>

        <div className="search-box">
          <span>⌕</span>
          <input
            placeholder="Search customers, destinations, email or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="table-wrap">

          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Destination</th>
                <th>Follow-up</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filtered.map((lead) => (
                <tr key={lead.id}>

                  <td>
                    <strong>{lead.customer_name}</strong>
                    <small className="customer-email">
                      {lead.email || lead.phone || ""}
                    </small>
                  </td>

                  <td>{lead.destination || "-"}</td>

                  <td>{lead.next_followup || "-"}</td>

                  <td>
                    Rs. {Number(
                      lead.quoted_amount || 0
                    ).toLocaleString()}
                  </td>

                  <td>
                    <select
                      className={`status-select status-${lead.status}`}
                      value={lead.status}
                      onChange={(e) =>
                        updateStatus(lead.id, e.target.value)
                      }
                    >
                      {statuses.map((status) => (
                        <option key={status} value={status}>
                          {status.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                  </td>

                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan="5" className="empty-state">
                    {search
                      ? "No matching inquiries found."
                      : "No inquiries yet. Add your first inquiry above."}
                  </td>
                </tr>
              )}

            </tbody>
          </table>

        </div>
      </section>

      <footer className="dashboard-footer">
        TrekLead — Manage your trekking business smarter.
      </footer>

    </main>
  );
}